import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('template_reviews')
export class TemplateReview {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) job_id!: string;
  @Column({ type: 'varchar', nullable: true }) template_id!: string | null;
  @Column() filename!: string;
  @Column({ default: 'queued' }) status!: string;
  @Column({ default: 'queued' }) stage!: string;
  @Column({ type: 'int', default: 0 }) progress!: number;
  @Column({ type: 'varchar', nullable: true }) message!: string | null;
  @Column({ type: 'varchar', nullable: true }) error!: string | null;
  @Column({ type: 'varchar', nullable: true }) verdict!: string | null;
  @Column({ type: 'int', default: 0 }) score!: number;
  @Column({ type: 'jsonb', nullable: true }) findings!: unknown;
  @CreateDateColumn() reviewed_at!: Date;
  @UpdateDateColumn() updated_at!: Date;
}
