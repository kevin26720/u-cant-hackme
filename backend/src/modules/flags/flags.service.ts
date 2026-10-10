import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { Flag } from '../../domain/entities/flag.entity';
import { UserFlag } from '../../domain/entities/user-flag.entity';
import { BitacoraService } from '../bitacora/bitacora.service';

@Injectable()
export class FlagsService {
  private readonly logger = new Logger(FlagsService.name);

  constructor(
    @InjectRepository(Flag)
    private readonly flagRepo: Repository<Flag>,
    @InjectRepository(UserFlag)
    private readonly userFlagRepo: Repository<UserFlag>,
    private readonly bitacoraService: BitacoraService,
  ) {}

  async submitFlag(userId: string, templateId: string, rawFlag: string) {
    const flagHash = crypto
      .createHash('sha256')
      .update(rawFlag.trim())
      .digest('hex');

    const flag = await this.flagRepo.findOne({
      where: { template_id: templateId, flag_hash: flagHash },
    });
    if (!flag) {
      throw new BadRequestException('Incorrect flag');
    }

    const already = await this.userFlagRepo.findOne({
      where: { user_id: userId, flag_id: flag.id },
    });
    if (already) {
      throw new BadRequestException('Flag already submitted');
    }

    const userFlag = this.userFlagRepo.create({
      user_id: userId,
      flag_id: flag.id,
    });
    await this.userFlagRepo.save(userFlag);

    // Auto-log in the user's bitácora
    try {
      await this.bitacoraService.autoLogFlagCapture(
        userId,
        templateId,
        '',
        rawFlag,
        flag.points,
      );
    } catch (err) {
      this.logger.warn(`Failed to auto-log flag capture in bitácora: ${err}`);
    }

    return { message: 'Correct flag!', points: flag.points };
  }

  async getUserProgress(userId: string) {
    const submissions = await this.userFlagRepo.find({
      where: { user_id: userId },
      relations: ['flag', 'flag.template'],
    });

    const totalPoints = submissions.reduce(
      (sum, uf) => sum + uf.flag.points,
      0,
    );

    return {
      totalPoints,
      solvedCount: submissions.length,
      submissions: submissions.map((uf) => ({
        flagId: uf.flag_id,
        templateId: uf.flag.template_id,
        templateName: uf.flag.template?.name,
        points: uf.flag.points,
        submittedAt: uf.submitted_at,
      })),
    };
  }

  async createFlag(templateId: string, rawFlag: string, points: number) {
    const flagHash = crypto
      .createHash('sha256')
      .update(rawFlag.trim())
      .digest('hex');

    const flag = this.flagRepo.create({
      template_id: templateId,
      flag_hash: flagHash,
      points,
    });
    return this.flagRepo.save(flag);
  }

  async getTemplateFlags(templateId: string) {
    return this.flagRepo.find({ where: { template_id: templateId } });
  }
}
