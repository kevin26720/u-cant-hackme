import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { Public } from '../../shared/decorators/public.decorator';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CommunityService } from './community.service';
import { CreatePostDto } from './dto/create-post.dto';
import { CreateCommentDto } from './dto/create-comment.dto';
import { QueryPostsDto } from './dto/query-posts.dto';

@ApiTags('Community')
@Controller('community')
export class CommunityController {
  constructor(private readonly communityService: CommunityService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('posts')
  @ApiOperation({ summary: 'Crear una publicación' })
  createPost(@CurrentUser('id') userId: string, @Body() dto: CreatePostDto) {
    return this.communityService.createPost(userId, dto);
  }

  @Public()
  @Get('posts')
  @ApiOperation({ summary: 'Listar publicaciones con filtros y paginación (público)' })
  listPosts(@Query() query: QueryPostsDto) {
    return this.communityService.getPosts(query);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('posts/me')
  @ApiOperation({ summary: 'Listar las publicaciones del usuario autenticado' })
  listPostsForUser(@CurrentUser('id') userId: string, @Query() query: QueryPostsDto) {
    return this.communityService.getPosts(query, userId);
  }

  @Public()
  @Get('posts/:id')
  @ApiOperation({ summary: 'Obtener una publicación por ID (público)' })
  getPost(@Param('id') id: string) {
    return this.communityService.getPostById(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('posts/:id/me')
  @ApiOperation({ summary: 'Estado de interacción del usuario con la publicación (like, etc.)' })
  getPostForUser(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.communityService.getPostById(id, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('posts/:id/comments')
  @ApiOperation({ summary: 'Comentar una publicación' })
  addComment(
    @Param('id') postId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.communityService.addComment(postId, userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('posts/:id/like')
  @ApiOperation({ summary: 'Dar like a una publicación' })
  likePost(@Param('id') postId: string, @CurrentUser('id') userId: string) {
    return this.communityService.likePost(postId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('posts/:id/like')
  @ApiOperation({ summary: 'Quitar el like de una publicación' })
  unlikePost(@Param('id') postId: string, @CurrentUser('id') userId: string) {
    return this.communityService.unlikePost(postId, userId);
  }

  @Public()
  @Get('tags')
  @ApiOperation({ summary: 'Listar etiquetas disponibles (público)' })
  listTags() {
    return this.communityService.listTags();
  }
}
