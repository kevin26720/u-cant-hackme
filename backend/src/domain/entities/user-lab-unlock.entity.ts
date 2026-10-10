import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Unique,
} from 'typeorm';
import { User } from './user.entity';
import { LabTemplate } from './lab-template.entity';

export enum UnlockSource {
  STARTER = 'starter',
  BOX = 'box',
}

@Entity('user_lab_unlocks')
@Unique(['user_id', 'template_id'])
export class UserLabUnlock {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  user_id!: string;

  @Column()
  template_id!: string;

  @Column({ type: 'enum', enum: UnlockSource, default: UnlockSource.BOX })
  source!: UnlockSource;

  @Column({ nullable: true })
  box_type?: string;

  @CreateDateColumn()
  created_at!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => LabTemplate, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'template_id' })
  template!: LabTemplate;
}
