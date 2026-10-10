/**
 * GenerationJob entity — tracks AI challenge generation jobs.
 */
import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';

export enum GenerationStatus {
    PENDING = 'pending',
    RESEARCHING = 'researching',
    GENERATING = 'generating',
    VALIDATING = 'validating',
    BUILDING = 'building',
    DEPLOYED = 'deployed',
    FAILED = 'failed',
}

@Entity('generation_jobs')
export class GenerationJob {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ default: 'web' })
    category!: string;

    @Column({ default: 'ctf' })
    challenge_type!: string;

    @Column({ default: 'easy' })
    difficulty!: string;

    @Column({
        type: 'enum',
        enum: GenerationStatus,
        default: GenerationStatus.PENDING,
    })
    status!: GenerationStatus;

    @Column({ nullable: true })
    generated_slug!: string;

    @Column({ type: 'text', nullable: true })
    llm_prompt!: string;

    @Column({ type: 'text', nullable: true })
    llm_response!: string;

    @Column({ type: 'text', nullable: true })
    cve_context!: string;

    @Column({ type: 'text', nullable: true })
    error!: string;

    @Column({ default: 0 })
    retry_count!: number;

    @CreateDateColumn()
    created_at!: Date;

    @UpdateDateColumn()
    updated_at!: Date;
}
