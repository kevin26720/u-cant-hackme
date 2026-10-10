/**
 * BitacoraEntry entity — User pentesting logbook entries.
 *
 * Tracks the user's methodology, tools, commands, and discoveries
 * during CTF challenges and machine exploitation.
 */
import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';
import { LabTemplate } from './lab-template.entity';

export enum PentestPhase {
    RECONNAISSANCE = 'reconnaissance',
    SCANNING = 'scanning',
    GAINING_ACCESS = 'gaining_access',
    MAINTAINING_ACCESS = 'maintaining_access',
    COVERING_TRACKS = 'covering_tracks',
}

export enum EntryType {
    NOTE = 'note',
    FLAG_CAPTURED = 'flag_captured',
    TOOL_USED = 'tool_used',
    RECON = 'recon',
    EXPLOIT = 'exploit',
    PRIVESC = 'privesc',
    CUSTOM = 'custom',
}

@Entity('bitacora_entries')
export class BitacoraEntry {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column()
    user_id!: string;

    @Column({ nullable: true })
    lab_template_id!: string;

    @Column({ nullable: true })
    lab_instance_id!: string;

    @Column({ type: 'enum', enum: EntryType, default: EntryType.NOTE })
    entry_type!: EntryType;

    @Column()
    title!: string;

    @Column({ type: 'text' })
    content!: string;

    @Column({ type: 'simple-array', nullable: true })
    tools_used!: string[];

    @Column({ type: 'simple-array', nullable: true })
    commands_executed!: string[];

    @Column({
        type: 'enum',
        enum: PentestPhase,
        default: PentestPhase.RECONNAISSANCE,
    })
    phase!: PentestPhase;

    @Column({ type: 'simple-array', nullable: true })
    screenshots!: string[];

    @CreateDateColumn()
    created_at!: Date;

    @UpdateDateColumn()
    updated_at!: Date;

    // ── Relations ─────────────────────────────────────────────────────────────

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id' })
    user!: User;

    @ManyToOne(() => LabTemplate, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'lab_template_id' })
    lab_template!: LabTemplate;
}
