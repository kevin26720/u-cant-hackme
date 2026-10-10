import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToMany,
} from 'typeorm';
import { CommunityPost } from './community-post.entity';

@Entity('community_tags')
export class CommunityTag {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column({ unique: true })
  slug!: string;

  @CreateDateColumn()
  created_at!: Date;

  @ManyToMany(() => CommunityPost, (post) => post.tags)
  posts!: CommunityPost[];
}
