import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from './user.entity';

export enum MockPaymentStatus {
  PENDING = 'pending',
  PAID = 'paid',
  CANCELED = 'canceled',
}

@Entity('mock_payments')
export class MockPayment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  user_id!: string;

  @Column()
  plan_id!: string;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  amount_usd!: string;

  @Column({ type: 'int' })
  credits!: number;

  @Column({ type: 'enum', enum: MockPaymentStatus, default: MockPaymentStatus.PENDING })
  status!: MockPaymentStatus;

  @Column({ default: 'mockpay' })
  provider!: string;

  @CreateDateColumn()
  created_at!: Date;

  @ManyToOne(() => User, (user) => user.payments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
