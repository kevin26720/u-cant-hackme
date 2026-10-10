import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { LabTemplate, Difficulty } from '../../domain/entities/lab-template.entity';
import { Flag } from '../../domain/entities/flag.entity';

interface LabMeta {
  name: string;
  slug: string;
  description: string;
  difficulty: Difficulty;
  category: string;
  challengeType: string;
  generatedBy: string;
  osType: string;
  flagHash: string;
  points: number;
  ports: string;
  timeLimit: number;
  cpu: number;
  memory: string;
  contextPath: string;
  cveRefs: string[];
  hints: string[];
}

@Injectable()
export class LabScannerService implements OnModuleInit {
  private readonly logger = new Logger(LabScannerService.name);
  private readonly labsRoot: string;

  constructor(
    @InjectRepository(LabTemplate)
    private readonly templateRepo: Repository<LabTemplate>,
    @InjectRepository(Flag)
    private readonly flagRepo: Repository<Flag>,
  ) {
    this.labsRoot = process.env.LABS_PATH || '/labs';
  }

  async onModuleInit(): Promise<void> {
    this.logger.log('=== Lab Scanner: scanning Dockerfiles ===');
    try {
      await this.syncLabs();
    } catch (err) {
      this.logger.error('Lab scan failed', err);
    }
  }

  async syncLabs(): Promise<void> {
    if (!fs.existsSync(this.labsRoot)) {
      this.logger.warn('Labs root not found: ' + this.labsRoot);
      return;
    }

    const entries = fs.readdirSync(this.labsRoot, { withFileTypes: true });
    const dirs = entries.filter((d) => d.isDirectory());
    const scannedSlugs: string[] = [];

    for (const dir of dirs) {
      if (dir.name.startsWith('reviewed-')) continue;
      const dfPath = path.join(this.labsRoot, dir.name, 'Dockerfile');
      if (!fs.existsSync(dfPath)) {
        continue;
      }

      const meta = this.parseDockerfile(dfPath, dir.name);
      if (!meta) {
        this.logger.warn('Skipping ' + dir.name + ': missing ctf.* labels');
        continue;
      }

      await this.upsertTemplate(meta);
      scannedSlugs.push(meta.slug);
      this.logger.log('Loaded: ' + meta.slug + ' [' + meta.difficulty + '] ' + meta.points + 'pts');
    }

    // Deactivate labs whose Dockerfile was removed
    const all = await this.templateRepo.find();
    for (const t of all) {
      // Only scanner-owned templates have a local docker_context. Templates
      // approved by DeepSeek use registry images and must remain published.
      if (t.docker_context && t.generated_by !== 'review' && !scannedSlugs.includes(t.docker_image) && t.is_active) {
        this.logger.log('Deactivating removed lab: ' + t.docker_image);
        t.is_active = false;
        await this.templateRepo.save(t);
      }
    }

    this.logger.log('=== Lab Scanner complete: ' + scannedSlugs.length + ' challenges ===');
  }

  private parseDockerfile(filepath: string, dirName: string): LabMeta | null {
    const raw = fs.readFileSync(filepath, 'utf-8');
    const content = raw.replace(/\\\s*\n/g, ' ');
    const labels: Record<string, string> = {};

    // Parse any ctf.* key/value pair regardless of whether Dockerfile repeats
    // LABEL on every line or uses a single multiline LABEL block.
    const pairRegex = /(ctf\.[a-z0-9_]+)=(?:"([^"]*?)"|'([^']*?)'|(\S+))/gi;
    let p: RegExpExecArray | null;
    while ((p = pairRegex.exec(content)) !== null) {
      const val = p[2] !== undefined ? p[2] : (p[3] !== undefined ? p[3] : p[4]);
      labels[p[1]] = val;
    }

    const slug = labels['ctf.slug'] || dirName;
    const name = labels['ctf.name'];
    const flagHash = labels['ctf.flag_hash'];
    const points = parseInt(labels['ctf.points'] || '0', 10);

    if (!name || !flagHash || points <= 0) {
      return null;
    }

    const diff = (labels['ctf.difficulty'] || 'easy').toLowerCase();
    const validDiffs: string[] = Object.values(Difficulty);
    const difficulty = validDiffs.includes(diff) ? (diff as Difficulty) : Difficulty.EASY;

    return {
      name,
      slug,
      description: labels['ctf.description'] || '',
      difficulty,
      category: labels['ctf.category'] || 'misc',
      challengeType: labels['ctf.challenge_type'] || 'ctf',
      generatedBy: labels['ctf.generated_by'] || 'manual',
      osType: labels['ctf.os_type'] || 'alpine',
      flagHash,
      points,
      ports: labels['ctf.ports'] || '80',
      timeLimit: parseInt(labels['ctf.time_limit'] || '60', 10),
      cpu: parseFloat(labels['ctf.cpu'] || '0.5'),
      memory: labels['ctf.memory'] || '256m',
      contextPath: dirName,
      cveRefs: labels['ctf.cve_refs'] ? labels['ctf.cve_refs'].split(',') : [],
      hints: labels['ctf.hints'] ? labels['ctf.hints'].split('|') : [],
    };
  }

  private async upsertTemplate(meta: LabMeta): Promise<void> {
    const existing = await this.templateRepo.findOne({
      where: { docker_image: meta.slug },
      relations: ['flags'],
    });

    let saved: LabTemplate;

    if (existing) {
      existing.name = meta.name;
      existing.description = meta.description;
      existing.difficulty = meta.difficulty;
      existing.max_time_minutes = meta.timeLimit;
      existing.cpu_limit = meta.cpu;
      existing.memory_limit = meta.memory;
      existing.docker_context = meta.contextPath;
      existing.ports = meta.ports;
      existing.is_active = true;
      existing.category = meta.category;
      existing.challenge_type = meta.challengeType;
      existing.generated_by = meta.generatedBy;
      existing.os_type = meta.osType;
      existing.cve_references = meta.cveRefs;
      existing.hints = meta.hints;
      saved = await this.templateRepo.save(existing);
    } else {
      const newTemplate = this.templateRepo.create({
        name: meta.name,
        description: meta.description,
        docker_image: meta.slug,
        docker_context: meta.contextPath,
        difficulty: meta.difficulty,
        max_time_minutes: meta.timeLimit,
        cpu_limit: meta.cpu,
        memory_limit: meta.memory,
        ports: meta.ports,
        is_active: true,
        category: meta.category,
        challenge_type: meta.challengeType,
        generated_by: meta.generatedBy,
        os_type: meta.osType,
        cve_references: meta.cveRefs,
        hints: meta.hints,
      });
      saved = await this.templateRepo.save(newTemplate);
    }

    const existingFlag = await this.flagRepo.findOne({
      where: { template_id: saved.id },
    });

    if (existingFlag) {
      existingFlag.flag_hash = meta.flagHash;
      existingFlag.points = meta.points;
      await this.flagRepo.save(existingFlag);
    } else {
      const newFlag = this.flagRepo.create({
        template_id: saved.id,
        flag_hash: meta.flagHash,
        points: meta.points,
      });
      await this.flagRepo.save(newFlag);
    }
  }
}
