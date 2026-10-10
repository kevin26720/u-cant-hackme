/**
 * BitacoraService — Manage pentesting logbook entries for users.
 */
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    BitacoraEntry,
    EntryType,
    PentestPhase,
} from '../../domain/entities/bitacora-entry.entity';

export interface CreateEntryDto {
    lab_template_id?: string;
    lab_instance_id?: string;
    entry_type?: EntryType;
    title: string;
    content: string;
    tools_used?: string[];
    commands_executed?: string[];
    phase?: PentestPhase;
}

export interface ExportedBitacora {
    user_id: string;
    exported_at: string;
    entries: BitacoraEntry[];
    stats: {
        total_entries: number;
        flags_captured: number;
        labs_attempted: number;
        tools_used: string[];
        phases_covered: string[];
    };
    markdown: string;
}

@Injectable()
export class BitacoraService {
    private readonly logger = new Logger(BitacoraService.name);

    constructor(
        @InjectRepository(BitacoraEntry)
        private readonly entryRepo: Repository<BitacoraEntry>,
    ) { }

    /**
     * Create a new bitácora entry for a user.
     */
    async createEntry(userId: string, dto: CreateEntryDto): Promise<BitacoraEntry> {
        const entry = this.entryRepo.create({
            user_id: userId,
            lab_template_id: dto.lab_template_id,
            lab_instance_id: dto.lab_instance_id,
            entry_type: dto.entry_type ?? EntryType.NOTE,
            title: dto.title,
            content: dto.content,
            tools_used: dto.tools_used ?? [],
            commands_executed: dto.commands_executed ?? [],
            phase: dto.phase ?? PentestPhase.RECONNAISSANCE,
        });

        return this.entryRepo.save(entry);
    }

    /**
     * Auto-log a flag capture (called by FlagsService when a flag is submitted).
     */
    async autoLogFlagCapture(
        userId: string,
        templateId: string,
        instanceId: string,
        flagValue: string,
        points: number,
    ): Promise<BitacoraEntry> {
        return this.createEntry(userId, {
            lab_template_id: templateId,
            lab_instance_id: instanceId,
            entry_type: EntryType.FLAG_CAPTURED,
            title: `🏴 Flag Captured — ${points} pts`,
            content: `Flag capturada exitosamente.\n\n**Puntos:** ${points}\n**Flag:** \`${flagValue}\``,
            phase: PentestPhase.GAINING_ACCESS,
        });
    }

    /**
     * Get all entries for a user, optionally filtered by lab.
     */
    async getEntries(
        userId: string,
        opts: { labTemplateId?: string; limit?: number } = {},
    ): Promise<BitacoraEntry[]> {
        const where: Record<string, unknown> = { user_id: userId };
        if (opts.labTemplateId) where.lab_template_id = opts.labTemplateId;

        return this.entryRepo.find({
            where,
            relations: ['lab_template'],
            order: { created_at: 'DESC' },
            take: opts.limit ?? 100,
        });
    }

    /**
     * Get a single entry (must belong to the user).
     */
    async getEntry(userId: string, entryId: string): Promise<BitacoraEntry> {
        const entry = await this.entryRepo.findOne({
            where: { id: entryId, user_id: userId },
            relations: ['lab_template'],
        });
        if (!entry) throw new NotFoundException('Bitácora entry not found');
        return entry;
    }

    /**
     * Update an entry (must belong to the user).
     */
    async updateEntry(
        userId: string,
        entryId: string,
        dto: Partial<CreateEntryDto>,
    ): Promise<BitacoraEntry> {
        const entry = await this.getEntry(userId, entryId);
        Object.assign(entry, dto);
        return this.entryRepo.save(entry);
    }

    /**
     * Delete an entry (must belong to the user).
     */
    async deleteEntry(userId: string, entryId: string): Promise<void> {
        const entry = await this.getEntry(userId, entryId);
        await this.entryRepo.remove(entry);
    }

    /**
     * Export the user's full bitácora as Markdown.
     */
    async exportBitacora(userId: string): Promise<ExportedBitacora> {
        const entries = await this.entryRepo.find({
            where: { user_id: userId },
            relations: ['lab_template'],
            order: { created_at: 'ASC' },
        });

        const flagEntries = entries.filter((e) => e.entry_type === EntryType.FLAG_CAPTURED);
        const labIds = new Set(entries.map((e) => e.lab_template_id).filter(Boolean));
        const allTools = new Set(entries.flatMap((e) => e.tools_used ?? []));
        const allPhases = new Set(entries.map((e) => e.phase));

        const markdown = this.buildExportMarkdown(entries);

        return {
            user_id: userId,
            exported_at: new Date().toISOString(),
            entries,
            stats: {
                total_entries: entries.length,
                flags_captured: flagEntries.length,
                labs_attempted: labIds.size,
                tools_used: Array.from(allTools),
                phases_covered: Array.from(allPhases),
            },
            markdown,
        };
    }

    private buildExportMarkdown(entries: BitacoraEntry[]): string {
        let md = `# 📓 Bitácora de Pentesting\n\n`;
        md += `> Exportado: ${new Date().toLocaleString()}\n\n---\n\n`;

        // Group by lab
        const byLab = new Map<string, BitacoraEntry[]>();
        for (const e of entries) {
            const key = e.lab_template?.name ?? 'General';
            if (!byLab.has(key)) byLab.set(key, []);
            byLab.get(key)!.push(e);
        }

        for (const [labName, labEntries] of byLab) {
            md += `## 🖥️ ${labName}\n\n`;

            for (const entry of labEntries) {
                const icon = this.getPhaseIcon(entry.phase);
                const typeIcon = this.getTypeIcon(entry.entry_type);
                md += `### ${typeIcon} ${entry.title}\n\n`;
                md += `- **Fase:** ${icon} ${entry.phase}\n`;
                md += `- **Tipo:** ${entry.entry_type}\n`;
                md += `- **Fecha:** ${entry.created_at}\n`;

                if (entry.tools_used?.length) {
                    md += `- **Herramientas:** ${entry.tools_used.map((t) => `\`${t}\``).join(', ')}\n`;
                }

                md += `\n${entry.content}\n\n`;

                if (entry.commands_executed?.length) {
                    md += '```bash\n' + entry.commands_executed.join('\n') + '\n```\n\n';
                }

                md += '---\n\n';
            }
        }

        return md;
    }

    private getPhaseIcon(phase: PentestPhase): string {
        const icons: Record<PentestPhase, string> = {
            [PentestPhase.RECONNAISSANCE]: '🔍',
            [PentestPhase.SCANNING]: '📡',
            [PentestPhase.GAINING_ACCESS]: '🎯',
            [PentestPhase.MAINTAINING_ACCESS]: '🔒',
            [PentestPhase.COVERING_TRACKS]: '🧹',
        };
        return icons[phase] ?? '📝';
    }

    private getTypeIcon(type: EntryType): string {
        const icons: Record<EntryType, string> = {
            [EntryType.NOTE]: '📝',
            [EntryType.FLAG_CAPTURED]: '🏴',
            [EntryType.TOOL_USED]: '🔧',
            [EntryType.RECON]: '🔍',
            [EntryType.EXPLOIT]: '💉',
            [EntryType.PRIVESC]: '👑',
            [EntryType.CUSTOM]: '⚡',
        };
        return icons[type] ?? '📝';
    }
}
