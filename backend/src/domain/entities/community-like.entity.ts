import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { User } from './user.entity';
import { CommunityPost } from './community-post.entity';

@Entity('community_likes')
@Unique(['post_id', 'user_id'])
export class CommunityLike {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  post_id!: string;

  @Column()
  user_id!: string;

  @CreateDateColumn()
  created_at!: Date;

  @ManyToOne(() => CommunityPost, (post) => post.likes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'post_id' })
  post!: CommunityPost;

  @ManyToOne(() => User, (user) => user.community_likes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
