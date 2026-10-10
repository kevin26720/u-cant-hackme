import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('koth_arenas')
export class KothArena {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ nullable: true })
  template_id?: string;

  @Column({ default: true })
  is_active!: boolean;

  @Column({ default: 60 })
  score_interval_seconds!: number;

  @Column({ default: 10 })
  points_per_interval!: number;

  @Column({ nullable: true })
  current_controller_user_id?: string;

  @Column({ type: 'timestamptz', nullable: true })
  controller_since?: Date;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}
