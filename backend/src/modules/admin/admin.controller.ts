import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags, ApiOperation } from '@nestjs/swagger';
import { FileFieldsInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { AdminService } from './admin.service';
import { ReviewService } from '../review/review.service';
import { CreateTemplateDto } from '../labs/dto/create-template.dto';
import { ReviewTemplateDto } from '../review/dto/review-template.dto';
import { CreateFlagDto } from './dto/create-flag.dto';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { UserRole } from '../../domain/entities/user.entity';
import { UploadMachineTemplateDto } from './dto/upload-machine-template.dto';

type UploadedMachineFiles = {
  dockerfile?: Array<{ originalname: string; fieldname: string; buffer: Buffer }>;
  machineFiles?: Array<{ originalname: string; fieldname: string; buffer: Buffer }>;
};

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly reviewService: ReviewService,
  ) {}

  @Post('templates')
  @ApiOperation({ summary: 'Crear una plantilla de laboratorio' })
  createTemplate(@Body() dto: CreateTemplateDto) {
    return this.adminService.createTemplate(dto);
  }

  /**
   * Same as `POST templates`, but routes the submission through the
   * DeepSeek review pipeline (RabbitMQ -> review-worker -> DeepSeek) first.
   * Only creates the template if the verdict comes back 'valid'; otherwise
   * responds 422 with the score/findings so the admin can fix it.
   */
  @Post('templates/review')
  @ApiOperation({ summary: 'Enviar plantilla al pipeline de revisión con IA (DeepSeek); responde 202' })
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(FilesInterceptor('files', 100, {
    preservePath: true,
    limits: { files: 100, fileSize: 5 * 1024 * 1024 },
  }))
  @ApiConsumes('multipart/form-data')
  submitTemplateForReview(
    @Body() dto: ReviewTemplateDto,
    @UploadedFiles() files: Array<{ originalname: string; mimetype: string; size: number; buffer: Buffer }>,
  ) {
    return this.reviewService.submit(dto, files);
  }

  @Post('templates/review/metadata')
  @ApiOperation({ summary: 'Inferir metadatos de una plantilla a partir de los archivos subidos' })
  @UseInterceptors(FilesInterceptor('files', 100, {
    preservePath: true,
    limits: { files: 100, fileSize: 5 * 1024 * 1024 },
  }))
  @ApiConsumes('multipart/form-data')
  inferTemplateMetadata(
    @UploadedFiles() files: Array<{ originalname: string; mimetype: string; size: number; buffer: Buffer }>,
  ) {
    return this.reviewService.inferMetadata(files);
  }

  @Get('templates/review/:jobId')
  @ApiOperation({ summary: 'Consultar el estado de un trabajo de revisión' })
  getTemplateReview(@Param('jobId') jobId: string) {
    return this.reviewService.getStatus(jobId);
  }

  @Post('templates/upload-machine')
  @ApiOperation({ summary: 'Subir una plantilla de máquina (Dockerfile + archivos)' })
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'dockerfile', maxCount: 1 },
      { name: 'machineFiles', maxCount: 200 },
    ]),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'dockerfile'],
      properties: {
        name: { type: 'string' },
        difficulty: { type: 'string', enum: ['easy', 'medium', 'hard', 'insane'] },
        max_time_minutes: { type: 'number' },
        cpu_limit: { type: 'number' },
        memory_limit: { type: 'string' },
        context_slug: { type: 'string' },
        ports: { type: 'string' },
        dockerfile: { type: 'string', format: 'binary' },
        machineFiles: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  uploadMachineTemplate(
    @Body() dto: UploadMachineTemplateDto,
    @UploadedFiles()
    files: UploadedMachineFiles,
  ) {
    return this.adminService.uploadMachineTemplate(dto, files);
  }

  @Patch('templates/:id')
  @ApiOperation({ summary: 'Actualizar parcialmente una plantilla' })
  updateTemplate(
    @Param('id') id: string,
    @Body() dto: Partial<CreateTemplateDto>,
  ) {
    return this.adminService.updateTemplate(id, dto);
  }

  @Get('instances')
  @ApiOperation({ summary: 'Listar instancias activas de todos los usuarios' })
  getActiveInstances() {
    return this.adminService.getActiveInstances();
  }

  @Delete('instances/:id')
  @ApiOperation({ summary: 'Forzar la destrucción de una instancia' })
  forceDestroy(@Param('id') id: string) {
    return this.adminService.forceDestroyInstance(id);
  }

  @Get('users')
  @ApiOperation({ summary: 'Listar usuarios' })
  getUsers() {
    return this.adminService.getUsers();
  }

  @Patch('users/:id/toggle-active')
  @ApiOperation({ summary: 'Activar/desactivar un usuario' })
  toggleUserActive(@Param('id') id: string) {
    return this.adminService.toggleUserActive(id);
  }

  @Post('flags')
  @ApiOperation({ summary: 'Crear una flag para una plantilla' })
  createFlag(@Body() dto: CreateFlagDto) {
    return this.adminService.createFlag(dto.templateId, dto.flag, dto.points);
  }

  @Get('audit')
  @ApiOperation({ summary: 'Consultar los registros de auditoría' })
  getAuditLogs() {
    return this.adminService.getAuditLogs();
  }
}
