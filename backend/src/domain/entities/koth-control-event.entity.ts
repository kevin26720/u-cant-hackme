import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

export enum KothControlAction {
  CLAIM = 'claim',
  HEARTBEAT = 'heartbeat',
  RELEASE = 'release',
  TICK = 'tick',
}

@Entity('koth_control_events')
export class KothControlEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  arena_id!: string;

  @Column({ nullable: true })
  user_id?: string;

  @Column({
    type: 'enum',
    enum: KothControlAction,
    default: KothControlAction.HEARTBEAT,
  })
  action!: KothControlAction;

  @Column({ default: 0 })
  points_awarded!: number;

  @CreateDateColumn()
  created_at!: Date;
}
