import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommunityController } from './community.controller';
import { CommunityService } from './community.service';
import { CommunityPost } from '../../domain/entities/community-post.entity';
import { CommunityComment } from '../../domain/entities/community-comment.entity';
import { CommunityLike } from '../../domain/entities/community-like.entity';
import { CommunityTag } from '../../domain/entities/community-tag.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CommunityPost,
      CommunityComment,
      CommunityLike,
      CommunityTag,
    ]),
  ],
  controllers: [CommunityController],
  providers: [CommunityService],
  exports: [CommunityService],
})
export class CommunityModule {}
