/**
 * ChallengeGeneratorService — Main pipeline that generates CTF challenges.
 *
 * Pipeline: CVE Research → Blueprint + RAG Context → LLM → Validate → Write Files → Deploy
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

import { LlmService } from './llm.service';
import { CveResearchService, CveEntry } from './cve-research.service';
import { getBlueprint, getCategories, Blueprint } from './blueprints';
import {
    GenerationJob,
    GenerationStatus,
} from '../../domain/entities/generation-job.entity';
import { LabTemplate } from '../../domain/entities/lab-template.entity';

export interface GenerateOptions {
    category: string;
    difficulty: 'easy' | 'medium' | 'hard' | 'insane';
    challengeType: 'ctf' | 'machine' | 'koth';
    /** Optional: specific CVE to base the challenge on */
    cveId?: string;
    /** Optional: custom instructions for the LLM */
    customPrompt?: string;
}

interface GeneratedChallenge {
    name: string;
    slug: string;
    description: string;
    category: string;
    challenge_type: string;
    difficulty: string;
    points: number;
    ports: string;
    time_limit: number;
    cpu: string;
    memory: string;
    flag: string;
    flag_hash: string;
    hints: string[];
    dockerfile: string;
    files: Record<string, string>;
    solution: {
        title: string;
        attack_vector: string;
        tools: string[];
        steps: { phase: string; description: string; commands: string[] }[];
        cve_references: string[];
        writeup_md: string;
    };
}

@Injectable()
export class ChallengeGeneratorService {
    private readonly logger = new Logger(ChallengeGeneratorService.name);
    private readonly labsRoot: string;
    private readonly maxRetries = 3;

    constructor(
        @InjectRepository(GenerationJob)
        private readonly jobRepo: Repository<GenerationJob>,
        @InjectRepository(LabTemplate)
        private readonly templateRepo: Repository<LabTemplate>,
        private readonly llm: LlmService,
        private readonly cveResearch: CveResearchService,
    ) {
        this.labsRoot = process.env.LABS_PATH || path.join(process.cwd(), '..', 'labs');
    }

    /**
     * Generate a new challenge — full pipeline.
     */
    async generate(opts: GenerateOptions): Promise<GenerationJob> {
        const job = this.jobRepo.create({
            category: opts.category,
            challenge_type: opts.challengeType,
            difficulty: opts.difficulty,
            status: GenerationStatus.PENDING,
        });
        const saved = await this.jobRepo.save(job);

        // Run pipeline async (don't block the request)
        this.runPipeline(saved.id, opts).catch((err) => {
            this.logger.error(`Pipeline failed for job ${saved.id}`, err);
        });

        return saved;
    }

    /**
     * Get all generation jobs, most recent first.
     */
    async getJobs(limit = 50): Promise<GenerationJob[]> {
        return this.jobRepo.find({
            order: { created_at: 'DESC' },
            take: limit,
        });
    }

    /**
     * Get a single generation job.
     */
    async getJob(id: string): Promise<GenerationJob | null> {
        return this.jobRepo.findOne({ where: { id } });
    }

    /**
     * Automatic generation cron — generates challenges for underrepresented categories.
     * Runs based on AUTO_GENERATE_CRON env var (disabled by default).
     */
    @Cron(process.env.AUTO_GENERATE_CRON || '0 0 31 2 *') // default: never (Feb 31)
    async autoGenerate(): Promise<void> {
        if (!process.env.AUTO_GENERATE_CRON) return;

        this.logger.log('=== Auto-generation triggered ===');

        // Find the category with fewest active templates
        const categories = getCategories();
        let minCategory = categories[0];
        let minCount = Infinity;

        for (const cat of categories) {
            const count = await this.templateRepo.count({
                where: { category: cat, is_active: true } as any,
            });
            if (count < minCount) {
                minCount = count;
                minCategory = cat;
            }
        }

        const difficulties = ['easy', 'medium', 'hard'] as const;
        const randomDiff = difficulties[Math.floor(Math.random() * difficulties.length)];

        this.logger.log(
            `Auto-generating: category=${minCategory} (${minCount} existing), difficulty=${randomDiff}`,
        );

        await this.generate({
            category: minCategory,
            difficulty: randomDiff,
            challengeType: 'ctf',
        });
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // PRIVATE PIPELINE
    // ═════════════════════════════════════════════════════════════════════════════

    private async runPipeline(jobId: string, opts: GenerateOptions): Promise<void> {
        const job = await this.jobRepo.findOneOrFail({ where: { id: jobId } });

        try {
            // ── Phase 1: Research CVEs ──────────────────────────────────────────
            await this.updateJob(job, GenerationStatus.RESEARCHING);
            const cves = await this.researchCves(opts);
            job.cve_context = JSON.stringify(cves.slice(0, 5));
            await this.jobRepo.save(job);

            // ── Phase 2: Generate with LLM ─────────────────────────────────────
            await this.updateJob(job, GenerationStatus.GENERATING);
            const challenge = await this.generateWithRetry(opts, cves, job);

            // ── Phase 3: Validate ──────────────────────────────────────────────
            await this.updateJob(job, GenerationStatus.VALIDATING);
            this.validateChallenge(challenge);

            // ── Phase 4: Write files ───────────────────────────────────────────
            await this.updateJob(job, GenerationStatus.BUILDING);
            await this.writeLabFiles(challenge);

            // ── Phase 5: Deployed ──────────────────────────────────────────────
            job.generated_slug = challenge.slug;
            await this.updateJob(job, GenerationStatus.DEPLOYED);
            this.logger.log(`✅ Challenge deployed: ${challenge.slug}`);
        } catch (err) {
            job.error = err instanceof Error ? err.message : String(err);
            await this.updateJob(job, GenerationStatus.FAILED);
            throw err;
        }
    }

    private async researchCves(opts: GenerateOptions): Promise<CveEntry[]> {
        if (opts.cveId) {
            const results = await this.cveResearch.search(opts.cveId, { maxResults: 1 });
            return results;
        }
        return this.cveResearch.searchByCategory(opts.category, {
            maxResults: 5,
            recentDays: 365,
        });
    }

    private async generateWithRetry(
        opts: GenerateOptions,
        cves: CveEntry[],
        job: GenerationJob,
    ): Promise<GeneratedChallenge> {
        const blueprint = getBlueprint(opts.category, opts.challengeType);
        let lastError = '';

        for (let attempt = 0; attempt < this.maxRetries; attempt++) {
            try {
                job.retry_count = attempt;
                await this.jobRepo.save(job);

                const prompt = this.buildPrompt(blueprint, opts, cves, lastError);
                job.llm_prompt = prompt;

                const challenge = await this.llm.chatJSON<GeneratedChallenge>({
                    messages: [
                        { role: 'system', content: blueprint.systemPrompt },
                        { role: 'user', content: prompt },
                    ],
                    temperature: 0.8,
                    maxTokens: 8192,
                });

                job.llm_response = JSON.stringify(challenge);
                await this.jobRepo.save(job);

                // Fix flag_hash if LLM got it wrong
                const correctHash = crypto
                    .createHash('sha256')
                    .update(challenge.flag)
                    .digest('hex');
                challenge.flag_hash = correctHash;

                // Ensure unique slug
                challenge.slug = await this.ensureUniqueSlug(challenge.slug);

                return challenge;
            } catch (err) {
                lastError = err instanceof Error ? err.message : String(err);
                this.logger.warn(
                    `Generation attempt ${attempt + 1}/${this.maxRetries} failed: ${lastError}`,
                );
            }
        }

        throw new Error(`Generation failed after ${this.maxRetries} attempts. Last error: ${lastError}`);
    }

    private buildPrompt(
        blueprint: Blueprint,
        opts: GenerateOptions,
        cves: CveEntry[],
        previousError: string,
    ): string {
        let prompt = `Generate a ${opts.difficulty.toUpperCase()} difficulty ${opts.category.toUpperCase()} challenge.\n\n`;
        prompt += `${blueprint.categoryGuidance}\n\n`;

        if (cves.length > 0) {
            prompt += `INSPIRATION — Recent real-world CVEs to base the challenge on:\n`;
            for (const cve of cves.slice(0, 3)) {
                prompt += `- ${cve.id} (${cve.severity}, score ${cve.score}): ${cve.description.slice(0, 200)}\n`;
            }
            prompt += `\nUse one or more of these CVEs as inspiration. The challenge should SIMULATE the vulnerability in a simplified, solvable way.\n\n`;
        }

        if (opts.customPrompt) {
            prompt += `ADDITIONAL INSTRUCTIONS: ${opts.customPrompt}\n\n`;
        }

        if (previousError) {
            prompt += `IMPORTANT: The previous attempt failed with this error: "${previousError}". Fix this issue in your response.\n\n`;
        }

        prompt += `Remember: Return ONLY valid JSON following the exact schema specified. The challenge MUST be solvable.`;

        return prompt;
    }

    private validateChallenge(challenge: GeneratedChallenge): void {
        if (!challenge.name) throw new Error('Missing challenge name');
        if (!challenge.slug) throw new Error('Missing challenge slug');
        if (!challenge.flag) throw new Error('Missing flag');
        if (!challenge.dockerfile) throw new Error('Missing Dockerfile');
        if (!challenge.files || !challenge.files['app.py']) {
            throw new Error('Missing app.py in files');
        }
        if (!challenge.solution) throw new Error('Missing solution/writeup');

        // Validate slug format
        if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(challenge.slug)) {
            challenge.slug = challenge.slug
                .toLowerCase()
                .replace(/[^a-z0-9-]/g, '-')
                .replace(/-+/g, '-')
                .replace(/^-|-$/g, '');
        }

        // Validate flag format
        if (!challenge.flag.startsWith('CTF{') || !challenge.flag.endsWith('}')) {
            throw new Error(`Invalid flag format: ${challenge.flag}`);
        }

        const files = challenge.files ?? {};
        const fileEntries = Object.entries(files);
        if (fileEntries.length === 0) {
            throw new Error('Challenge must include at least one file');
        }

        for (const [filename] of fileEntries) {
            if (!filename || path.isAbsolute(filename) || filename.includes('..')) {
                throw new Error(`Unsafe file path: ${filename}`);
            }

            // Allow only simple relative paths to prevent traversal or shell-like tokens.
            if (!/^[a-zA-Z0-9._\/-]+$/.test(filename)) {
                throw new Error(`Invalid file path characters: ${filename}`);
            }
        }

        this.logger.log(`Validation passed for: ${challenge.slug}`);
    }

    private async ensureUniqueSlug(slug: string): Promise<string> {
        let candidate = slug;
        let attempts = 0;

        while (attempts < 10) {
            const existingTemplate = await this.templateRepo.findOne({
                where: { docker_image: candidate },
            });
            const existingDir = fs.existsSync(path.join(this.labsRoot, candidate));

            if (!existingTemplate && !existingDir) {
                return candidate;
            }

            const suffix = `${Date.now().toString(36).slice(-4)}${crypto.randomBytes(2).toString('hex')}`;
            candidate = `${slug}-${suffix}`;
            attempts += 1;
        }

        throw new Error(`Could not generate unique slug for ${slug}`);
    }

    private async writeLabFiles(challenge: GeneratedChallenge): Promise<void> {
        const labDir = path.join(this.labsRoot, challenge.slug);

        // Create directory
        if (!fs.existsSync(labDir)) {
            fs.mkdirSync(labDir, { recursive: true });
        }

        // Write Dockerfile
        fs.writeFileSync(path.join(labDir, 'Dockerfile'), challenge.dockerfile, 'utf-8');

        // Write application files
        for (const [filename, content] of Object.entries(challenge.files)) {
            const targetPath = path.resolve(labDir, filename);
            const allowedRoot = `${path.resolve(labDir)}${path.sep}`;
            if (!targetPath.startsWith(allowedRoot)) {
                throw new Error(`Blocked write outside lab directory: ${filename}`);
            }

            fs.mkdirSync(path.dirname(targetPath), { recursive: true });
            fs.writeFileSync(targetPath, content, 'utf-8');
        }

        // Write solution as SOLUTION.md (admin-only, not served to players)
        if (challenge.solution) {
            const solutionMd = this.buildSolutionMarkdown(challenge);
            fs.writeFileSync(path.join(labDir, 'SOLUTION.md'), solutionMd, 'utf-8');
        }

        // Write hints file
        if (challenge.hints && challenge.hints.length > 0) {
            fs.writeFileSync(
                path.join(labDir, 'HINTS.json'),
                JSON.stringify(challenge.hints, null, 2),
                'utf-8',
            );
        }

        this.logger.log(`Lab files written to: ${labDir}`);
    }

    private buildSolutionMarkdown(challenge: GeneratedChallenge): string {
        const sol = challenge.solution;
        let md = `# ${sol.title}\n\n`;
        md += `> Generado automáticamente por IA — verificar antes de usar\n\n`;
        md += `## Vector de Ataque\n\n${sol.attack_vector}\n\n`;
        md += `## Herramientas Necesarias\n\n`;
        md += sol.tools.map((t) => `- \`${t}\``).join('\n') + '\n\n';
        md += `## Pasos\n\n`;

        for (const step of sol.steps) {
            md += `### ${step.phase.charAt(0).toUpperCase() + step.phase.slice(1)}\n\n`;
            md += `${step.description}\n\n`;
            if (step.commands.length > 0) {
                md += '```bash\n' + step.commands.join('\n') + '\n```\n\n';
            }
        }

        if (sol.cve_references.length > 0) {
            md += `## CVEs Relacionados\n\n`;
            md += sol.cve_references.map((c) => `- ${c}`).join('\n') + '\n\n';
        }

        md += `## Flag\n\n\`${challenge.flag}\`\n\n`;

        if (sol.writeup_md) {
            md += `## Writeup Detallado\n\n${sol.writeup_md}\n`;
        }

        return md;
    }

    private async updateJob(job: GenerationJob, status: GenerationStatus): Promise<void> {
        job.status = status;
        await this.jobRepo.save(job);
        this.logger.log(`Job ${job.id} → ${status}`);
    }
}

