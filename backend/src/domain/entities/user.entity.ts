import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
} from 'typeorm';
import { LabInstance } from './lab-instance.entity';
import { UserFlag } from './user-flag.entity';
import { AuditLog } from './audit-log.entity';
import { CommunityPost } from './community-post.entity';
import { CommunityComment } from './community-comment.entity';
import { CommunityLike } from './community-like.entity';
import { UserLabUnlock } from './user-lab-unlock.entity';
import { MockPayment } from './mock-payment.entity';

export enum UserRole {
  USER = 'user',
  ADMIN = 'admin',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  email!: string;

  @Column({ type: 'varchar', nullable: true })
  password_hash!: string | null;

  /** Logto user id (their `sub`) — credential storage/verification lives
   *  in Logto now, not here; password_hash stays only for accounts created
   *  before this migration (or never gets set for new ones). */
  @Column({ type: 'varchar', nullable: true, unique: true })
  logto_id!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'local' })
  auth_provider!: 'local' | 'github';

  @Column({ type: 'varchar', nullable: true, unique: true })
  github_id!: string | null;

  @Column({ type: 'varchar', nullable: true })
  github_username!: string | null;

  @Column({ type: 'enum', enum: UserRole, default: UserRole.USER })
  role!: UserRole;

  @Column({ default: true })
  is_active!: boolean;

  @Column({ type: 'int', default: 400 })
  box_credits!: number;

  @CreateDateColumn()
  created_at!: Date;

  @OneToMany(() => LabInstance, (instance) => instance.user)
  lab_instances!: LabInstance[];

  @OneToMany(() => UserFlag, (uf) => uf.user)
  user_flags!: UserFlag[];

  @OneToMany(() => AuditLog, (log) => log.user)
  audit_logs!: AuditLog[];

  @OneToMany(() => CommunityPost, (post) => post.author)
  community_posts!: CommunityPost[];

  @OneToMany(() => CommunityComment, (comment) => comment.author)
  community_comments!: CommunityComment[];

  @OneToMany(() => CommunityLike, (like) => like.user)
  community_likes!: CommunityLike[];

  @OneToMany(() => UserLabUnlock, (unlock) => unlock.user)
  lab_unlocks!: UserLabUnlock[];

  @OneToMany(() => MockPayment, (payment) => payment.user)
  payments!: MockPayment[];
}
