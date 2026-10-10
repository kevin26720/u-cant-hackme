import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import {
  KothControlAction,
  KothControlEvent,
} from '../../domain/entities/koth-control-event.entity';
import { KothArena } from '../../domain/entities/koth-arena.entity';
import { KothScore } from '../../domain/entities/koth-score.entity';
import { KothParticipant } from '../../domain/entities/koth-participant.entity';
import { Flag } from '../../domain/entities/flag.entity';

@Injectable()
export class KothService {
  constructor(
    @InjectRepository(KothArena)
    private readonly arenaRepo: Repository<KothArena>,
    @InjectRepository(KothScore)
    private readonly scoreRepo: Repository<KothScore>,
    @InjectRepository(KothControlEvent)
    private readonly eventRepo: Repository<KothControlEvent>,
    @InjectRepository(KothParticipant)
    private readonly participantRepo: Repository<KothParticipant>,
    @InjectRepository(Flag)
    private readonly flagRepo: Repository<Flag>,
  ) {}

  async createArena(input: {
    name: string;
    templateId?: string;
    scoreIntervalSeconds?: number;
    pointsPerInterval?: number;
  }): Promise<KothArena> {
    const arena = this.arenaRepo.create({
      name: input.name,
      template_id: input.templateId,
      score_interval_seconds: input.scoreIntervalSeconds ?? 60,
      points_per_interval: input.pointsPerInterval ?? 10,
      is_active: true,
    });
    return this.arenaRepo.save(arena);
  }

  async listArenas(): Promise<KothArena[]> {
    return this.arenaRepo.find({ order: { created_at: 'DESC' } });
  }

  async claimArena(arenaId: string, userId: string) {
    const arena = await this.getArenaOrFail(arenaId);
    if (!arena.is_active) throw new BadRequestException('Arena is not active');

    await this.accrueArenaPoints(arena);

    let participant = await this.participantRepo.findOne({
      where: { arena_id: arena.id, user_id: userId },
    });
    if (!participant) {
      participant = this.participantRepo.create({
        arena_id: arena.id,
        user_id: userId,
      });
      await this.participantRepo.save(participant);
    }

    if (arena.current_controller_user_id === userId) {
      await this.logEvent(arena.id, userId, KothControlAction.HEARTBEAT, 0);
      return { message: 'Already controlling arena', arena };
    }

    arena.current_controller_user_id = userId;
    arena.controller_since = new Date();
    await this.arenaRepo.save(arena);
    await this.logEvent(arena.id, userId, KothControlAction.CLAIM, 0);

    return { message: 'Arena claimed', arena };
  }

  async heartbeat(arenaId: string, userId: string) {
    const arena = await this.getArenaOrFail(arenaId);
    if (arena.current_controller_user_id !== userId) {
      throw new BadRequestException('You do not control this arena');
    }

    await this.logEvent(arena.id, userId, KothControlAction.HEARTBEAT, 0);
    return { message: 'Heartbeat accepted' };
  }

  async releaseArena(arenaId: string, userId: string) {
    const arena = await this.getArenaOrFail(arenaId);
    if (arena.current_controller_user_id !== userId) {
      throw new BadRequestException('You do not control this arena');
    }

    await this.accrueArenaPoints(arena);
    arena.current_controller_user_id = undefined;
    arena.controller_since = undefined;
    await this.arenaRepo.save(arena);
    await this.logEvent(arena.id, userId, KothControlAction.RELEASE, 0);

    return { message: 'Arena released' };
  }

  async verifyArenaFlag(arenaId: string, userId: string, rawFlag: string) {
    const arena = await this.getArenaOrFail(arenaId);
    if (arena.current_controller_user_id !== userId) {
      throw new BadRequestException('Claim the arena before verifying flag');
    }
    if (!arena.template_id) {
      throw new BadRequestException('Arena has no template flag configured');
    }

    const participant = await this.getOrCreateParticipant(arena.id, userId);
    if (participant.flag_verified_at) {
      return {
        message: 'Flag already verified for this arena',
        verified: true,
        verifiedAt: participant.flag_verified_at,
      };
    }

    const flagHash = crypto
      .createHash('sha256')
      .update(rawFlag.trim())
      .digest('hex');

    const flag = await this.flagRepo.findOne({
      where: { template_id: arena.template_id, flag_hash: flagHash },
    });
    if (!flag) {
      throw new BadRequestException('Incorrect KoTH flag');
    }

    participant.flag_verified_at = new Date();
    await this.participantRepo.save(participant);

    return {
      message: 'KoTH flag verified. Scoring is now enabled.',
      verified: true,
      verifiedAt: participant.flag_verified_at,
    };
  }

  async getMyArenaStatus(arenaId: string, userId: string) {
    const arena = await this.getArenaOrFail(arenaId);
    const participant = await this.participantRepo.findOne({
      where: { arena_id: arena.id, user_id: userId },
    });

    const isController = arena.current_controller_user_id === userId;
    const isVerified = Boolean(participant?.flag_verified_at);

    return {
      arenaId: arena.id,
      isController,
      isVerified,
      canScore: isController && isVerified,
      verifiedAt: participant?.flag_verified_at,
      currentControllerUserId: arena.current_controller_user_id,
    };
  }

  async getLeaderboard(arenaId: string) {
    await this.getArenaOrFail(arenaId);
    const scores = await this.scoreRepo.find({
      where: { arena_id: arenaId },
      order: { total_points: 'DESC', hold_seconds: 'DESC', updated_at: 'ASC' },
    });

    return scores.map((s, idx) => ({
      rank: idx + 1,
      userId: s.user_id,
      totalPoints: s.total_points,
      holdSeconds: s.hold_seconds,
      updatedAt: s.updated_at,
    }));
  }

  @Cron('*/1 * * * *')
  async accrueTick(): Promise<void> {
    const arenas = await this.arenaRepo.find({ where: { is_active: true } });
    for (const arena of arenas) {
      await this.accrueArenaPoints(arena);
    }
  }

  private async getArenaOrFail(arenaId: string): Promise<KothArena> {
    const arena = await this.arenaRepo.findOne({ where: { id: arenaId } });
    if (!arena) throw new NotFoundException('Arena not found');
    return arena;
  }

  private async accrueArenaPoints(arena: KothArena): Promise<void> {
    if (!arena.current_controller_user_id || !arena.controller_since) return;

    const participant = await this.participantRepo.findOne({
      where: {
        arena_id: arena.id,
        user_id: arena.current_controller_user_id,
      },
    });
    if (!participant?.flag_verified_at) {
      await this.logEvent(
        arena.id,
        arena.current_controller_user_id,
        KothControlAction.TICK,
        0,
      );
      return;
    }

    const now = new Date();
    const elapsedSeconds = Math.floor((now.getTime() - arena.controller_since.getTime()) / 1000);
    if (elapsedSeconds < arena.score_interval_seconds) return;

    const intervals = Math.floor(elapsedSeconds / arena.score_interval_seconds);
    const awardedPoints = intervals * arena.points_per_interval;
    const awardedSeconds = intervals * arena.score_interval_seconds;

    let score = await this.scoreRepo.findOne({
      where: {
        arena_id: arena.id,
        user_id: arena.current_controller_user_id,
      },
    });

    if (!score) {
      score = this.scoreRepo.create({
        arena_id: arena.id,
        user_id: arena.current_controller_user_id,
        total_points: 0,
        hold_seconds: 0,
      });
    }

    score.total_points += awardedPoints;
    score.hold_seconds += awardedSeconds;
    await this.scoreRepo.save(score);

    arena.controller_since = new Date(
      arena.controller_since.getTime() + awardedSeconds * 1000,
    );
    await this.arenaRepo.save(arena);

    await this.logEvent(
      arena.id,
      arena.current_controller_user_id,
      KothControlAction.TICK,
      awardedPoints,
    );
  }

  private async getOrCreateParticipant(
    arenaId: string,
    userId: string,
  ): Promise<KothParticipant> {
    const existing = await this.participantRepo.findOne({
      where: { arena_id: arenaId, user_id: userId },
    });
    if (existing) return existing;

    const participant = this.participantRepo.create({
      arena_id: arenaId,
      user_id: userId,
    });
    return this.participantRepo.save(participant);
  }

  private async logEvent(
    arenaId: string,
    userId: string | undefined,
    action: KothControlAction,
    pointsAwarded: number,
  ): Promise<void> {
    const event = this.eventRepo.create({
      arena_id: arenaId,
      user_id: userId,
      action,
      points_awarded: pointsAwarded,
    });
    await this.eventRepo.save(event);
  }
}
