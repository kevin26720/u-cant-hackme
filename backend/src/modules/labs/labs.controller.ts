import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { LabsService } from './labs.service';
import { StartLabDto } from './dto/start-lab.dto';
import { OpenCrateDto } from './dto/open-crate.dto';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { Public } from '../../shared/decorators/public.decorator';
import { UserRole } from '../../domain/entities/user.entity';

@ApiTags('Labs')
@Controller('labs')
export class LabsController {
  constructor(private readonly labsService: LabsService) {}

  @Public()
  @Get('templates')
  @ApiOperation({ summary: 'Listar plantillas de laboratorio (público)' })
  getTemplates() {
    return this.labsService.getTemplates();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('templates/unlocks')
  @ApiOperation({ summary: 'Listar plantillas con su estado de desbloqueo para el usuario' })
  getTemplatesWithUnlocks(
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.labsService.getTemplatesWithUnlocks(userId, role);
  }

  @Public()
  @Get('templates/:id')
  @ApiOperation({ summary: 'Obtener una plantilla por ID (público)' })
  getTemplate(@Param('id') id: string) {
    return this.labsService.getTemplate(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('templates/:id/artifacts/:index')
  @ApiOperation({ summary: 'Descargar un artefacto de la plantilla por índice' })
  async downloadArtifact(
    @Param('id') id: string,
    @Param('index') index: string,
    @Res() response: Response,
  ) {
    const artifact = await this.labsService.getArtifact(id, Number(index));
    response.setHeader('Content-Type', artifact.content_type || 'application/octet-stream');
    response.setHeader('Content-Length', String(artifact.size));
    response.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(artifact.name.split('/').pop() || 'challenge-file')}`);
    response.send(artifact.buffer);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('crates/status')
  @ApiOperation({ summary: 'Estado de los cofres (crates) del usuario' })
  getCratesStatus(@CurrentUser('id') userId: string) {
    return this.labsService.getCrateStatus(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('crates/open')
  @ApiOperation({ summary: 'Abrir un cofre (bronze por defecto)' })
  openCrate(
    @CurrentUser('id') userId: string,
    @Body() dto: OpenCrateDto,
  ) {
    return this.labsService.openCrate(userId, dto.type ?? 'bronze');
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('start')
  @ApiOperation({ summary: 'Iniciar una instancia de laboratorio' })
  startLab(
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
    @Body() dto: StartLabDto,
  ) {
    return this.labsService.startLab(userId, dto.templateId, role);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('active')
  @ApiOperation({ summary: 'Obtener la instancia de laboratorio activa del usuario' })
  getActiveInstance(@CurrentUser('id') userId: string) {
    return this.labsService.getActiveInstance(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('stop/:id')
  @ApiOperation({ summary: 'Detener una instancia de laboratorio' })
  stopLab(
    @CurrentUser('id') userId: string,
    @Param('id') instanceId: string,
  ) {
    return this.labsService.stopLab(userId, instanceId);
  }

  /**
   * GET /labs/:id/logs
   * Returns the last N lines of stdout+stderr from the lab container.
   * Only accessible by the instance owner (ownership enforced in service).
   * Actividad B-12 — container log endpoint.
   */
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get(':id/logs')
  @ApiOperation({ summary: 'Obtener las últimas N líneas de logs del contenedor (query tail, 200 por defecto)' })
  getContainerLogs(
    @CurrentUser('id') userId: string,
    @Param('id') instanceId: string,
    @Query('tail') tail?: string,
  ) {
    return this.labsService.getContainerLogs(
      userId,
      instanceId,
      tail ? parseInt(tail, 10) : 200,
    );
  }
}
