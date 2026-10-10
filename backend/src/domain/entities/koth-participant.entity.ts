import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('koth_participants')
@Index(['arena_id', 'user_id'], { unique: true })
export class KothParticipant {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  arena_id!: string;

  @Column()
  user_id!: string;

  @Column({ type: 'timestamptz', nullable: true })
  flag_verified_at?: Date;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}