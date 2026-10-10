import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { mkdir, writeFile, access } from 'node:fs/promises';
import * as path from 'node:path';
import { AuditLog } from '../../domain/entities/audit-log.entity';
import { LabsService } from '../labs/labs.service';
import { UsersService } from '../users/users.service';
import { FlagsService } from '../flags/flags.service';
import { VpnService } from '../../infrastructure/vpn/vpn.service';
import { CreateTemplateDto } from '../labs/dto/create-template.dto';
import { UploadMachineTemplateDto } from './dto/upload-machine-template.dto';
import { Difficulty } from '../../domain/entities/lab-template.entity';

type UploadedMachineFiles = {
  dockerfile?: Array<{ originalname: string; fieldname: string; buffer: Buffer }>;
  machineFiles?: Array<{ originalname: string; fieldname: string; buffer: Buffer }>;
};

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
    private readonly labsService: LabsService,
    private readonly usersService: UsersService,
    private readonly flagsService: FlagsService,
    private readonly vpnService: VpnService,
  ) {}

  async createTemplate(dto: CreateTemplateDto) {
    return this.labsService.createTemplate(dto);
  }

  async uploadMachineTemplate(
    dto: UploadMachineTemplateDto,
    files: UploadedMachineFiles,
  ) {
    const dockerfile = files?.dockerfile?.[0];
    if (!dockerfile) {
      throw new BadRequestException('Dockerfile is required');
    }

    const machineFiles = files?.machineFiles ?? [];
    const contextSlugBase = this.toSlug(dto.context_slug || dto.name);
    const labsRoot = process.env.LABS_PATH || path.join(process.cwd(), '..', 'labs');
    const contextSlug = await this.ensureUniqueContextSlug(labsRoot, contextSlugBase);
    const contextDir = path.join(labsRoot, contextSlug);

    await mkdir(contextDir, { recursive: true });
    await writeFile(path.join(contextDir, 'Dockerfile'), dockerfile.buffer);

    for (const file of machineFiles) {
      const relative = this.sanitizeRelativePath(file.originalname || file.fieldname);
      if (!relative) continue;

      const targetPath = path.resolve(contextDir, relative);
      const allowedRoot = `${path.resolve(contextDir)}${path.sep}`;
      if (!targetPath.startsWith(allowedRoot)) {
        throw new BadRequestException(`Invalid file path: ${file.originalname}`);
      }

      await mkdir(path.dirname(targetPath), { recursive: true });
      await writeFile(targetPath, file.buffer);
    }

    const template: CreateTemplateDto = {
      name: dto.name,
      docker_image: contextSlug,
      docker_context: contextSlug,
      difficulty: dto.difficulty || Difficulty.MEDIUM,
      max_time_minutes: dto.max_time_minutes ?? 60,
      cpu_limit: dto.cpu_limit ?? 0.5,
      memory_limit: dto.memory_limit ?? '256m',
      ports: dto.ports || '80',
    };

    const created = await this.labsService.createTemplate(template);

    return {
      message: 'Machine template uploaded successfully.',
      template: created,
      contextPath: contextSlug,
      filesWritten: machineFiles.length + 1,
    };
  }

  async updateTemplate(id: string, dto: Partial<CreateTemplateDto>) {
    return this.labsService.updateTemplate(id, dto);
  }

  async getActiveInstances() {
    return this.labsService.getAllActiveInstances();
  }

  async forceDestroyInstance(instanceId: string) {
    return this.labsService.forceDestroyInstance(instanceId);
  }

  async getUsers() {
    return this.usersService.findAll();
  }

  async toggleUserActive(userId: string) {
    const result = await this.usersService.toggleActive(userId);

    // If user was deactivated, revoke their VPN certificate
    if (!result.is_active) {
      this.vpnService.revokeCert(userId).catch((err) => {
        this.logger.warn(
          `VPN cert revocation failed for ${userId}`,
          err,
        );
      });
    }

    return result;
  }

  async createFlag(templateId: string, rawFlag: string, points: number) {
    return this.flagsService.createFlag(templateId, rawFlag, points);
  }

  async getAuditLogs(limit = 100) {
    return this.auditRepo.find({
      relations: ['user'],
      order: { timestamp: 'DESC' },
      take: limit,
    });
  }

  private toSlug(input: string): string {
    const slug = input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 50);

    return slug || `machine-${Date.now()}`;
  }

  private sanitizeRelativePath(input: string): string {
    const normalized = input.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized) return '';
    if (normalized.includes('..')) {
      throw new BadRequestException(`Invalid path segment in file: ${input}`);
    }
    return normalized;
  }

  private async ensureUniqueContextSlug(labsRoot: string, slug: string): Promise<string> {
    let candidate = slug;
    let index = 1;

    while (true) {
      const target = path.join(labsRoot, candidate);
      try {
        await access(target);
        candidate = `${slug}-${index}`;
        index += 1;
      } catch {
        return candidate;
      }
    }
  }
}
