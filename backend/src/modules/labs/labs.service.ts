import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LabTemplate } from '../../domain/entities/lab-template.entity';
import {
  LabInstance,
  LabStatus,
} from '../../domain/entities/lab-instance.entity';
import { DockerService } from '../../infrastructure/docker/docker.service';
import { VpnService } from '../../infrastructure/vpn/vpn.service';
import { CreateTemplateDto } from './dto/create-template.dto';
import { UserFlag } from '../../domain/entities/user-flag.entity';
import {
  UserLabUnlock,
  UnlockSource,
} from '../../domain/entities/user-lab-unlock.entity';
import { User, UserRole } from '../../domain/entities/user.entity';
import { MinioStorageService } from '../../infrastructure/minio/minio-storage.service';

type CrateType = 'bronze' | 'silver' | 'elite';

const CRATE_COSTS: Record<CrateType, number> = {
  bronze: 1,
  silver: 2,
  elite: 3,
};

@Injectable()
export class LabsService {
  private readonly logger = new Logger(LabsService.name);
  private static readonly ATTACKER_IMAGE = 'ctf-lab-attacker:latest';
  private static readonly ATTACKER_CONTEXT = '/labs/attacker';

  constructor(
    @InjectRepository(LabTemplate)
    private readonly templateRepo: Repository<LabTemplate>,
    @InjectRepository(LabInstance)
    private readonly instanceRepo: Repository<LabInstance>,
    @InjectRepository(UserFlag)
    private readonly userFlagRepo: Repository<UserFlag>,
    @InjectRepository(UserLabUnlock)
    private readonly unlockRepo: Repository<UserLabUnlock>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dockerService: DockerService,
    private readonly vpnService: VpnService,
    private readonly minio: MinioStorageService,
  ) {}

  async getTemplates() {
    const templates = await this.templateRepo.find({
      where: { is_active: true },
      order: { difficulty: 'ASC' },
      relations: ['flags'],
    });

    return templates.map((t) => {
      t.artifact_prefix = undefined as any;
      if (t.flags) {
        t.flags = t.flags.map((f) => {
          const { flag_hash, ...safeFlag } = f;
          return safeFlag as typeof f;
        });
      }
      return t;
    });
  }

  async getTemplatesWithUnlocks(userId: string, role?: UserRole) {
    const templates = await this.getTemplates();
    if (role === UserRole.ADMIN) {
      return templates.map((t) => ({ ...t, unlocked: true, unlock_source: 'admin' }));
    }

    const starterIds = this.getStarterTemplateIds(templates);
    const unlocks = await this.unlockRepo.find({ where: { user_id: userId } });
    const unlockedByBox = new Set(unlocks.map((u) => u.template_id));

    return templates.map((t) => {
      const isStarter = starterIds.has(t.id);
      const isBox = unlockedByBox.has(t.id);
      return {
        ...t,
        unlocked: isStarter || isBox,
        unlock_source: isStarter ? 'starter' : isBox ? 'box' : 'locked',
      };
    });
  }

  async getCrateStatus(userId: string) {
    const progress = await this.getUserProgressSummary(userId);
    const user = await this.userRepo.findOne({ where: { id: userId }, select: ['id', 'box_credits'] });
    const bonusCredits = Math.max(0, user?.box_credits ?? 0);
    const crateUnlocks = await this.unlockRepo.find({
      where: { user_id: userId, source: UnlockSource.BOX },
      select: ['box_type'],
    });
    const openedBoxes = crateUnlocks.length;
    const spentBoxes = crateUnlocks.reduce((acc, unlock) => {
      const type = (unlock.box_type as CrateType | undefined) ?? 'bronze';
      return acc + (CRATE_COSTS[type] ?? CRATE_COSTS.bronze);
    }, 0);
    const earnedBoxes = this.calculateEarnedBoxes(progress.totalPoints);
    const availableBoxes = Math.max(0, earnedBoxes + bonusCredits - spentBoxes);

    const templatesWithUnlocks = await this.getTemplatesWithUnlocks(userId);
    const lockedCount = templatesWithUnlocks.filter((t: any) => !t.unlocked).length;

    return {
      totalPoints: progress.totalPoints,
      solvedCount: progress.solvedCount,
      earnedBoxes,
      bonusCredits,
      openedBoxes,
      spentBoxes,
      availableBoxes,
      lockedLabs: lockedCount,
      crateCosts: CRATE_COSTS,
    };
  }

  async openCrate(userId: string, type: CrateType = 'bronze') {
    const status = await this.getCrateStatus(userId);
    const cost = CRATE_COSTS[type] ?? CRATE_COSTS.bronze;
    if (status.availableBoxes < cost) {
      throw new BadRequestException(
        `No tienes saldo suficiente para caja ${type.toUpperCase()}. Requiere ${cost} cajas base.`,
      );
    }

    const templatesWithUnlocks = await this.getTemplatesWithUnlocks(userId);
    const locked = templatesWithUnlocks.filter((t: any) => !t.unlocked);

    if (locked.length === 0) {
      return {
        message: 'Ya tienes todos los laboratorios desbloqueados.',
        unlocked: null,
        status,
      };
    }

    const selected = this.pickByCrateWeight(type, locked as any[]);
    if (!selected) {
      throw new BadRequestException('No fue posible seleccionar un laboratorio para desbloquear.');
    }

    await this.unlockRepo.insert({
      user_id: userId,
      template_id: selected.id,
      source: UnlockSource.BOX,
      box_type: type,
    });

    await this.consumeBonusCredits(userId, cost);

    const nextStatus = await this.getCrateStatus(userId);
    return {
      message: `Caja ${type.toUpperCase()} abierta (${cost}): ${selected.name} desbloqueado.`,
      unlocked: {
        id: selected.id,
        name: selected.name,
        difficulty: selected.difficulty,
        category: selected.category,
      },
      status: nextStatus,
    };
  }

  async getTemplate(id: string) {
    const t = await this.templateRepo.findOne({ 
      where: { id },
      relations: ['flags'],
    });
    if (!t) throw new NotFoundException('Template not found');
    t.artifact_prefix = undefined as any;

    if (t.flags) {
      t.flags = t.flags.map((f) => {
        const { flag_hash, ...safeFlag } = f;
        return safeFlag as typeof f;
      });
    }

    return t;
  }

  async getArtifact(templateId: string, index: number) {
    const template = await this.templateRepo.findOne({ where: { id: templateId, is_active: true } });
    if (!template || template.delivery_mode !== 'download' || !template.artifact_prefix) {
      throw new NotFoundException('Archivos del reto no encontrados');
    }
    const item = template.artifact_manifest?.[index];
    if (!item) throw new NotFoundException('Archivo del reto no encontrado');
    const buffer = await this.minio.getObject(template.artifact_prefix, item.name);
    return { ...item, buffer };
  }

  async createTemplate(dto: CreateTemplateDto) {
    const template = this.templateRepo.create(dto);
    return this.templateRepo.save(template);
  }

  async updateTemplate(id: string, dto: Partial<CreateTemplateDto>) {
    const t = await this.getTemplate(id);
    Object.assign(t, dto);
    return this.templateRepo.save(t);
  }

  async startLab(userId: string, templateId: string, role?: UserRole) {
    const active = await this.instanceRepo.findOne({
      where: { user_id: userId, status: LabStatus.RUNNING },
    });
    if (active) {
      throw new BadRequestException(
        'You already have a running lab. Stop it before starting a new one.',
      );
    }

    const template = await this.getTemplate(templateId);
    if (template.delivery_mode === 'download') {
      throw new BadRequestException('Este reto se entrega mediante archivos; descárgalos desde su página');
    }
    if (role !== UserRole.ADMIN) {
      const templatesWithUnlocks = await this.getTemplatesWithUnlocks(userId, role);
      const selected = templatesWithUnlocks.find((t: any) => t.id === templateId);
      if (!selected?.unlocked) {
        throw new ForbiddenException('Laboratorio bloqueado. Abre cajas para desbloquear operaciones.');
      }
    }

    const networkName = `lab_net_${userId.slice(0, 8)}_${Date.now()}`;
    const suffix = `${userId.slice(0, 8)}_${Date.now()}`;
    const containerName = `lab_${suffix}`;
    const attackerContainerName = `attacker_${suffix}`;

    // Build or pull the challenge image
    const imageTag = `ctf-lab-${template.docker_image}:latest`;
    if (template.docker_context) {
      // Build from local Dockerfile in /labs/{context}
      const contextPath = `/labs/${template.docker_context}`;
      this.logger.log(`Building image ${imageTag} from ${contextPath}`);
      try {
        await this.dockerService.buildImage(contextPath, imageTag);
      } catch (error) {
        this.logger.error(
          `Failed to build lab image for template ${template.id} (${template.docker_context})`,
          error instanceof Error ? error.stack : undefined,
        );
        throw new BadRequestException(
          this.buildFriendlyBuildErrorMessage(template.name, template.docker_context, error),
        );
      }
    } else {
      // Pull from registry
      const exists = await this.dockerService.imageExists(template.docker_image);
      if (!exists) {
        await this.dockerService.pullImage(template.docker_image);
      }
    }

    // Determine the final image name to use
    const finalImage = template.docker_context ? imageTag : template.docker_image;

    let attackerImageReady = false;
    try {
      attackerImageReady = await this.dockerService.imageExists(LabsService.ATTACKER_IMAGE);
      if (!attackerImageReady) {
        this.logger.log(`Building attacker image ${LabsService.ATTACKER_IMAGE} from ${LabsService.ATTACKER_CONTEXT}`);
        await this.dockerService.buildImage(LabsService.ATTACKER_CONTEXT, LabsService.ATTACKER_IMAGE);
        attackerImageReady = true;
      }
    } catch (error) {
      this.logger.warn('Attacker image build failed; terminal will fall back to target container');
    }

    const networkId = await this.dockerService.createNetwork(networkName);

    try {
      await this.vpnService.connectNetworkToVpn(networkId);
    } catch {
      this.logger.warn('VPN connection to lab network skipped');
    }

    const { containerId, ipAddress, hostPort } =
      await this.dockerService.createContainer({
        image: finalImage,
        name: containerName,
        networkId,
        cpuLimit: template.cpu_limit,
        memoryLimit: template.memory_limit,
        ports: template.ports || '80',
      });

    let attackerContainerId: string | null = null;
    if (attackerImageReady) {
      try {
        const attacker = await this.dockerService.createContainer({
          image: LabsService.ATTACKER_IMAGE,
          name: attackerContainerName,
          networkId,
          cpuLimit: Math.min(1, Math.max(0.25, template.cpu_limit)),
          memoryLimit: '512m',
          exposeToHost: false,
        });
        attackerContainerId = attacker.containerId;
      } catch (error) {
        const details = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Could not create attacker container; terminal will use target container (${details})`);
      }
    }

    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + template.max_time_minutes);

    const instance = this.instanceRepo.create({
      user_id: userId,
      template_id: templateId,
      container_id: containerId,
      attacker_container_id: attackerContainerId ?? undefined,
      network_id: networkId,
      vpn_ip: ipAddress,
      host_port: hostPort,
      expires_at: expiresAt,
      status: LabStatus.RUNNING,
    });

    return this.instanceRepo.save(instance);
  }

  async getActiveInstance(userId: string) {
    const instance = await this.instanceRepo.findOne({
      where: { user_id: userId, status: LabStatus.RUNNING },
      relations: ['template'],
    });
    return instance;
  }

  async getAllActiveInstances() {
    return this.instanceRepo.find({
      where: { status: LabStatus.RUNNING },
      relations: ['template', 'user'],
    });
  }

  /**
   * Retrieves container logs for a running lab instance owned by `userId`.
   * Only the instance owner can access logs — ownership check prevents IDOR.
   * Actividad B-12 — container log endpoint.
   */
  async getContainerLogs(
    userId: string,
    instanceId: string,
    tail = 200,
  ): Promise<{ lines: string[]; instanceId: string; containerId: string }> {
    const instance = await this.instanceRepo.findOne({
      where: { id: instanceId, user_id: userId },
    });
    if (!instance) {
      throw new NotFoundException(
        'Instance not found or does not belong to this user',
      );
    }
    if (
      instance.status !== LabStatus.RUNNING &&
      instance.status !== LabStatus.STOPPED
    ) {
      throw new BadRequestException('Instance is not in a readable state');
    }
    const lines = await this.dockerService.getLogs(instance.container_id, tail);
    return { lines, instanceId: instance.id, containerId: instance.container_id };
  }

  async stopLab(userId: string, instanceId: string) {
    const instance = await this.instanceRepo.findOne({
      where: { id: instanceId, user_id: userId, status: LabStatus.RUNNING },
    });
    if (!instance) throw new NotFoundException('No active instance found');
    await this.destroyInstance(instance, LabStatus.STOPPED);
    return { message: 'Lab stopped' };
  }

  async forceDestroyInstance(instanceId: string) {
    const instance = await this.instanceRepo.findOne({
      where: { id: instanceId, status: LabStatus.RUNNING },
    });
    if (!instance) throw new NotFoundException('Instance not found');
    await this.destroyInstance(instance, LabStatus.STOPPED);
    return { message: 'Instance destroyed' };
  }

  async destroyInstance(instance: LabInstance, status: LabStatus) {
    this.logger.log(`Destroying instance ${instance.id}`);
    if (instance.attacker_container_id) {
      await this.dockerService.removeContainer(instance.attacker_container_id);
    }
    await this.dockerService.removeContainer(instance.container_id);
    await this.vpnService.disconnectNetworkFromVpn(instance.network_id);
    await this.dockerService.removeNetwork(instance.network_id);
    instance.status = status;
    await this.instanceRepo.save(instance);
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async handleExpiredInstances() {
    const expired = await this.instanceRepo.find({
      where: {
        status: LabStatus.RUNNING,
        expires_at: LessThan(new Date()),
      },
    });

    for (const instance of expired) {
      this.logger.log(`Auto-expiring instance ${instance.id}`);
      await this.destroyInstance(instance, LabStatus.EXPIRED);
    }
  }

  private getStarterTemplateIds(templates: LabTemplate[]): Set<string> {
    const easy = templates.filter((t) => t.difficulty === 'easy').map((t) => t.id);
    if (easy.length > 0) return new Set(easy);
    return new Set(templates.slice(0, 2).map((t) => t.id));
  }

  private async getUserProgressSummary(userId: string): Promise<{ totalPoints: number; solvedCount: number }> {
    const rows = await this.userFlagRepo
      .createQueryBuilder('uf')
      .innerJoin('uf.flag', 'f')
      .select('COALESCE(SUM(f.points),0)', 'totalPoints')
      .addSelect('COUNT(uf.id)', 'solvedCount')
      .where('uf.user_id = :userId', { userId })
      .getRawOne<{ totalPoints: string; solvedCount: string }>();

    return {
      totalPoints: parseInt(rows?.totalPoints ?? '0', 10) || 0,
      solvedCount: parseInt(rows?.solvedCount ?? '0', 10) || 0,
    };
  }

  private pickByCrateWeight(type: CrateType, templates: Array<{ difficulty: string } & Record<string, any>>) {
    const weighted = templates.map((t) => ({
      template: t,
      weight: this.getDifficultyWeight(type, t.difficulty),
    }));
    const total = weighted.reduce((acc, w) => acc + w.weight, 0);
    if (total <= 0) return null;

    let roll = Math.random() * total;
    for (const item of weighted) {
      roll -= item.weight;
      if (roll <= 0) return item.template;
    }
    return weighted[weighted.length - 1]?.template ?? null;
  }

  private getDifficultyWeight(type: CrateType, difficulty: string): number {
    const table: Record<CrateType, Record<string, number>> = {
      bronze: { easy: 60, medium: 30, hard: 9, insane: 1 },
      silver: { easy: 20, medium: 50, hard: 25, insane: 5 },
      elite: { easy: 5, medium: 20, hard: 40, insane: 35 },
    };
    return table[type]?.[difficulty] ?? 10;
  }

  private calculateEarnedBoxes(totalPoints: number): number {
    if (totalPoints < 200) return 1;
    if (totalPoints < 500) return 2;
    if (totalPoints < 900) return 3;
    if (totalPoints < 1400) return 4;
    return 5 + Math.floor((totalPoints - 1400) / 600);
  }

  private async consumeBonusCredits(userId: string, amount: number): Promise<void> {
    if (amount <= 0) return;
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) return;
    user.box_credits = Math.max(0, (user.box_credits ?? 0) - amount);
    await this.userRepo.save(user);
  }

  private buildFriendlyBuildErrorMessage(
    templateName: string,
    dockerContext: string,
    error: unknown,
  ): string {
    const raw = this.extractErrorText(error);
    const parseMatch = raw.match(/dockerfile parse error line\s+(\d+)/i);
    const instructionMatch = raw.match(/unknown instruction:\s*([^\s]+)/i);

    if (parseMatch) {
      const line = parseMatch[1];
      const instruction = instructionMatch?.[1];
      if (instruction) {
        return `No se pudo iniciar el laboratorio "${templateName}" porque su Dockerfile en /labs/${dockerContext} tiene un error de sintaxis en la linea ${line} (instruccion no valida: ${instruction}).`;
      }
      return `No se pudo iniciar el laboratorio "${templateName}" porque su Dockerfile en /labs/${dockerContext} tiene un error de sintaxis en la linea ${line}.`;
    }

    return `No se pudo iniciar el laboratorio "${templateName}" porque fallo la construccion de su imagen Docker en /labs/${dockerContext}. Revisa el Dockerfile y los archivos del contexto.`;
  }

  private extractErrorText(error: unknown): string {
    if (error instanceof Error) {
      return [error.message, error.stack].filter(Boolean).join('\n');
    }
    if (typeof error === 'string') {
      return error;
    }
    return '';
  }
}
