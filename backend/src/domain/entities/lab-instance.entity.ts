import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';
import { User } from './user.entity';
import { LabTemplate } from './lab-template.entity';

export enum LabStatus {
  RUNNING = 'running',
  STOPPED = 'stopped',
  EXPIRED = 'expired',
  ERROR = 'error',
}

@Entity('lab_instances')
export class LabInstance {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  user_id!: string;

  @Column()
  template_id!: string;

  @Column({ nullable: true })
  container_id!: string;

  @Column({ nullable: true })
  attacker_container_id!: string;

  @Column({ nullable: true })
  network_id!: string;

  @Column({ nullable: true })
  vpn_ip!: string;

  @Column({ nullable: true })
  host_port!: number;

  @CreateDateColumn()
  started_at!: Date;

  @Column({ type: 'timestamptz' })
  expires_at!: Date;

  @Column({ type: 'enum', enum: LabStatus, default: LabStatus.RUNNING })
  status!: LabStatus;

  @ManyToOne(() => User, (user) => user.lab_instances)
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => LabTemplate, (template) => template.instances)
  @JoinColumn({ name: 'template_id' })
  template!: LabTemplate;
}
