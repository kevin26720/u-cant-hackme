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
import { Flag } from './flag.entity';

@Entity('user_flags')
@Unique(['user_id', 'flag_id'])
export class UserFlag {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  user_id!: string;

  @Column()
  flag_id!: string;

  @CreateDateColumn()
  submitted_at!: Date;

  @ManyToOne(() => User, (user) => user.user_flags)
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => Flag, (flag) => flag.user_flags)
  @JoinColumn({ name: 'flag_id' })
  flag!: Flag;
}
