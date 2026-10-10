import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CommunityPost } from '../../domain/entities/community-post.entity';
import { CommunityComment } from '../../domain/entities/community-comment.entity';
import { CommunityLike } from '../../domain/entities/community-like.entity';
import { CommunityTag } from '../../domain/entities/community-tag.entity';
import { CreatePostDto } from './dto/create-post.dto';
import { CreateCommentDto } from './dto/create-comment.dto';
import { QueryPostsDto } from './dto/query-posts.dto';

@Injectable()
export class CommunityService {
  constructor(
    @InjectRepository(CommunityPost)
    private readonly postRepo: Repository<CommunityPost>,
    @InjectRepository(CommunityComment)
    private readonly commentRepo: Repository<CommunityComment>,
    @InjectRepository(CommunityLike)
    private readonly likeRepo: Repository<CommunityLike>,
    @InjectRepository(CommunityTag)
    private readonly tagRepo: Repository<CommunityTag>,
  ) {}

  async createPost(userId: string, dto: CreatePostDto) {
    const tags = await this.resolveTags(dto.tags ?? []);

    const post = this.postRepo.create({
      author_id: userId,
      title: dto.title.trim(),
      content: dto.content.trim(),
      tags,
    });
    const saved = await this.postRepo.save(post);
    return this.getPostById(saved.id, userId, false);
  }

  async getPosts(query: QueryPostsDto, currentUserId?: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.postRepo
      .createQueryBuilder('p')
      .leftJoin('p.author', 'a')
      .leftJoinAndSelect('p.tags', 't')
      .select([
        'p.id',
        'p.author_id',
        'p.title',
        'p.content',
        'p.is_pinned',
        'p.views_count',
        'p.created_at',
        'p.updated_at',
        'a.id',
        'a.email',
        't.id',
        't.name',
        't.slug',
      ]);

    if (query.q?.trim()) {
      qb.andWhere('(p.title ILIKE :q OR p.content ILIKE :q)', {
        q: `%${query.q.trim()}%`,
      });
    }

    if (query.tag?.trim()) {
      qb.andWhere('t.slug = :tag', { tag: query.tag.trim().toLowerCase() });
    }

    if (query.sort === 'popular') {
      qb
        .addSelect(
          '(SELECT COUNT(1) FROM community_likes cl WHERE cl.post_id = p.id)',
          'likes_count',
        )
        .addSelect(
          '(SELECT COUNT(1) FROM community_comments cc WHERE cc.post_id = p.id)',
          'comments_count',
        )
        .orderBy('likes_count', 'DESC')
        .addOrderBy('comments_count', 'DESC')
        .addOrderBy('p.created_at', 'DESC');
    } else {
      qb.orderBy('p.created_at', 'DESC');
    }

    qb.skip(skip).take(limit);

    const [posts, total] = await qb.getManyAndCount();
    const enriched = await this.decoratePosts(posts, currentUserId);

    return {
      items: enriched,
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    };
  }

  async getPostById(id: string, currentUserId?: string, increaseViews = true) {
    if (increaseViews) {
      await this.postRepo.increment({ id }, 'views_count', 1);
    }

    const post = await this.postRepo
      .createQueryBuilder('p')
      .leftJoin('p.author', 'a')
      .leftJoinAndSelect('p.tags', 't')
      .select([
        'p.id',
        'p.author_id',
        'p.title',
        'p.content',
        'p.is_pinned',
        'p.views_count',
        'p.created_at',
        'p.updated_at',
        'a.id',
        'a.email',
        't.id',
        't.name',
        't.slug',
      ])
      .where('p.id = :id', { id })
      .getOne();

    if (!post) throw new NotFoundException('Post not found');

    const [decorated] = await this.decoratePosts([post], currentUserId);
    const comments = await this.getCommentsForPost(id);
    return { ...decorated, comments };
  }

  async addComment(postId: string, userId: string, dto: CreateCommentDto) {
    const post = await this.postRepo.findOne({ where: { id: postId } });
    if (!post) throw new NotFoundException('Post not found');

    const comment = this.commentRepo.create({
      post_id: postId,
      author_id: userId,
      content: dto.content.trim(),
    });
    await this.commentRepo.save(comment);

    return this.getCommentsForPost(postId);
  }

  async likePost(postId: string, userId: string) {
    const post = await this.postRepo.findOne({ where: { id: postId } });
    if (!post) throw new NotFoundException('Post not found');

    const existing = await this.likeRepo.findOne({
      where: { post_id: postId, user_id: userId },
    });
    if (existing) {
      return { liked: true };
    }

    const like = this.likeRepo.create({ post_id: postId, user_id: userId });
    await this.likeRepo.save(like);
    return { liked: true };
  }

  async unlikePost(postId: string, userId: string) {
    const existing = await this.likeRepo.findOne({
      where: { post_id: postId, user_id: userId },
    });
    if (!existing) {
      return { liked: false };
    }

    await this.likeRepo.remove(existing);
    return { liked: false };
  }

  async listTags() {
    return this.tagRepo.find({ order: { name: 'ASC' } });
  }

  private async resolveTags(inputTags: string[]): Promise<CommunityTag[]> {
    const normalized = Array.from(
      new Set(
        inputTags
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => ({ name: t.slice(0, 40), slug: this.slugify(t) })),
      ).values(),
    ).slice(0, 12);

    if (normalized.length === 0) return [];

    const slugs = normalized.map((t) => t.slug);
    const existing = await this.tagRepo.find({ where: { slug: In(slugs) } });
    const existingMap = new Map(existing.map((t) => [t.slug, t]));

    const toCreate = normalized
      .filter((t) => !existingMap.has(t.slug))
      .map((t) => this.tagRepo.create({ name: t.name, slug: t.slug }));

    const created = toCreate.length > 0 ? await this.tagRepo.save(toCreate) : [];
    return [...existing, ...created];
  }

  private slugify(input: string): string {
    const slug = input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
    return slug.slice(0, 50) || 'tag';
  }

  private async getCommentsForPost(postId: string) {
    const comments = await this.commentRepo
      .createQueryBuilder('c')
      .leftJoin('c.author', 'a')
      .select([
        'c.id',
        'c.post_id',
        'c.author_id',
        'c.content',
        'c.created_at',
        'c.updated_at',
        'a.id',
        'a.email',
      ])
      .where('c.post_id = :postId', { postId })
      .orderBy('c.created_at', 'ASC')
      .getMany();

    return comments;
  }

  private async decoratePosts(posts: CommunityPost[], currentUserId?: string) {
    if (posts.length === 0) return [];

    const postIds = posts.map((p) => p.id);

    const likeRows = await this.likeRepo
      .createQueryBuilder('l')
      .select('l.post_id', 'postId')
      .addSelect('COUNT(1)', 'count')
      .where('l.post_id IN (:...postIds)', { postIds })
      .groupBy('l.post_id')
      .getRawMany();

    const commentRows = await this.commentRepo
      .createQueryBuilder('c')
      .select('c.post_id', 'postId')
      .addSelect('COUNT(1)', 'count')
      .where('c.post_id IN (:...postIds)', { postIds })
      .groupBy('c.post_id')
      .getRawMany();

    const likeMap = new Map(likeRows.map((r) => [r.postId, parseInt(r.count, 10) || 0]));
    const commentMap = new Map(commentRows.map((r) => [r.postId, parseInt(r.count, 10) || 0]));

    let likedByMeSet = new Set<string>();
    if (currentUserId) {
      const likedRows = await this.likeRepo.find({
        where: { user_id: currentUserId, post_id: In(postIds) },
      });
      likedByMeSet = new Set(likedRows.map((r) => r.post_id));
    }

    return posts.map((p) => ({
      ...p,
      likesCount: likeMap.get(p.id) ?? 0,
      commentsCount: commentMap.get(p.id) ?? 0,
      likedByMe: likedByMeSet.has(p.id),
    }));
  }
}
