import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  ManyToMany,
  JoinTable,
} from 'typeorm';
import { User } from './user.entity';
import { CommunityComment } from './community-comment.entity';
import { CommunityLike } from './community-like.entity';
import { CommunityTag } from './community-tag.entity';

@Entity('community_posts')
export class CommunityPost {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  author_id!: string;

  @Column()
  title!: string;

  @Column({ type: 'text' })
  content!: string;

  @Column({ default: false })
  is_pinned!: boolean;

  @Column({ default: 0 })
  views_count!: number;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;

  @ManyToOne(() => User, (user) => user.community_posts, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'author_id' })
  author!: User;

  @OneToMany(() => CommunityComment, (comment) => comment.post)
  comments!: CommunityComment[];

  @OneToMany(() => CommunityLike, (like) => like.post)
  likes!: CommunityLike[];

  @ManyToMany(() => CommunityTag, (tag) => tag.posts, { cascade: false })
  @JoinTable({
    name: 'community_post_tags',
    joinColumn: { name: 'post_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' },
  })
  tags!: CommunityTag[];
}
