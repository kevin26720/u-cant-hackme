import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('prompt_injection_progress')
export class PromptInjectionProgress {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  user_id!: string;

  @Column({ default: 1 })
  current_level!: number;

  @Column({ type: 'simple-array', default: '' })
  completed_levels!: string[];

  @Column({ type: 'int', default: 0 })
  score!: number;

  @Column({ type: 'int', default: 0 })
  total_attempts!: number;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}
