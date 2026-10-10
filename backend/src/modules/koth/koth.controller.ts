import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { Public } from '../../shared/decorators/public.decorator';
import { Roles } from '../../shared/decorators/roles.decorator';
import { UserRole } from '../../domain/entities/user.entity';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { CreateKothArenaDto } from './dto/create-koth-arena.dto';
import { VerifyKothFlagDto } from './dto/verify-koth-flag.dto';
import { KothService } from './koth.service';

@ApiTags('KoTH')
@Controller('koth')
export class KothController {
  constructor(private readonly kothService: KothService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('arenas')
  @ApiOperation({ summary: 'Crear una arena King of the Hill (admin)' })
  createArena(@Body() dto: CreateKothArenaDto) {
    return this.kothService.createArena({
      name: dto.name,
      templateId: dto.templateId,
      scoreIntervalSeconds: dto.scoreIntervalSeconds,
      pointsPerInterval: dto.pointsPerInterval,
    });
  }

  @Public()
  @Get('arenas')
  @ApiOperation({ summary: 'Listar arenas KotH (público)' })
  listArenas() {
    return this.kothService.listArenas();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('arenas/:id/claim')
  @ApiOperation({ summary: 'Reclamar la colina de una arena' })
  claim(@Param('id') arenaId: string, @CurrentUser('id') userId: string) {
    return this.kothService.claimArena(arenaId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('arenas/:id/heartbeat')
  @ApiOperation({ summary: 'Enviar heartbeat para mantener la colina' })
  heartbeat(@Param('id') arenaId: string, @CurrentUser('id') userId: string) {
    return this.kothService.heartbeat(arenaId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('arenas/:id/release')
  @ApiOperation({ summary: 'Liberar la colina' })
  release(@Param('id') arenaId: string, @CurrentUser('id') userId: string) {
    return this.kothService.releaseArena(arenaId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('arenas/:id/verify-flag')
  @ApiOperation({ summary: 'Verificar la flag de la arena' })
  verifyFlag(
    @Param('id') arenaId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: VerifyKothFlagDto,
  ) {
    return this.kothService.verifyArenaFlag(arenaId, userId, dto.flag);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('arenas/:id/me')
  @ApiOperation({ summary: 'Estado del usuario en la arena' })
  myStatus(@Param('id') arenaId: string, @CurrentUser('id') userId: string) {
    return this.kothService.getMyArenaStatus(arenaId, userId);
  }

  @Public()
  @Get('arenas/:id/leaderboard')
  @ApiOperation({ summary: 'Tabla de posiciones de la arena (público)' })
  leaderboard(@Param('id') arenaId: string) {
    return this.kothService.getLeaderboard(arenaId);
  }
}
