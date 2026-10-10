import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('koth_scores')
@Index(['arena_id', 'user_id'], { unique: true })
export class KothScore {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  arena_id!: string;

  @Column()
  user_id!: string;

  @Column({ default: 0 })
  total_points!: number;

  @Column({ default: 0 })
  hold_seconds!: number;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}
