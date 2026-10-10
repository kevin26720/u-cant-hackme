import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  user_id!: string;

  @Column()
  action!: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown>;

  @CreateDateColumn()
  timestamp!: Date;

  @ManyToOne(() => User, (user) => user.audit_logs, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
