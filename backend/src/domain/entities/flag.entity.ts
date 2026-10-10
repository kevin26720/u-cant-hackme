import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { LabTemplate } from './lab-template.entity';
import { UserFlag } from './user-flag.entity';

@Entity('flags')
export class Flag {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  template_id!: string;

  @Column()
  flag_hash!: string;

  @Column({ default: 100 })
  points!: number;

  @ManyToOne(() => LabTemplate, (template) => template.flags)
  @JoinColumn({ name: 'template_id' })
  template!: LabTemplate;

  @OneToMany(() => UserFlag, (uf) => uf.flag)
  user_flags!: UserFlag[];
}
