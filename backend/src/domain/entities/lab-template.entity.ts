import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
} from 'typeorm';
import { LabInstance } from './lab-instance.entity';
import { Flag } from './flag.entity';

export enum Difficulty {
  EASY = 'easy',
  MEDIUM = 'medium',
  HARD = 'hard',
  INSANE = 'insane',
}

@Entity('lab_templates')
export class LabTemplate {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ nullable: true })
  description!: string;

  @Column()
  docker_image!: string;

  @Column({ nullable: true })
  docker_context!: string;

  @Column({ type: 'enum', enum: Difficulty, default: Difficulty.EASY })
  difficulty!: Difficulty;

  @Column({ default: 60 })
  max_time_minutes!: number;

  @Column({ type: 'float', default: 0.5 })
  cpu_limit!: number;

  @Column({ default: '256m' })
  memory_limit!: string;

  @Column({ default: '80' })
  ports!: string;

  @Column({ default: true })
  is_active!: boolean;

  @Column({ default: 'ctf' })
  challenge_type!: string;

  @Column({ default: 'web' })
  category!: string;

  @Column({ default: 'manual' })
  generated_by!: string;

  @Column({ default: 'container' })
  delivery_mode!: string;

  @Column({ nullable: true })
  artifact_prefix!: string;

  @Column({ type: 'simple-json', nullable: true })
  artifact_manifest!: Array<{ name: string; size: number; content_type: string }>;

  @Column({ type: 'text', nullable: true })
  solution_md!: string;

  @Column({ nullable: true })
  os_type!: string;

  @Column({ type: 'simple-array', nullable: true })
  cve_references!: string[];

  @Column({ type: 'simple-array', nullable: true })
  hints!: string[];

  @OneToMany(() => LabInstance, (instance) => instance.template)
  instances!: LabInstance[];

  @OneToMany(() => Flag, (flag) => flag.template)
  flags!: Flag[];
}
