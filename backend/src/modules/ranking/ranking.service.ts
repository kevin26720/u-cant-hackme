import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserFlag } from '../../domain/entities/user-flag.entity';

export interface RankingEntry {
  userId: string;
  email: string;
  totalPoints: number;
  solvedCount: number;
}

@Injectable()
export class RankingService {
  constructor(
    @InjectRepository(UserFlag)
    private readonly userFlagRepo: Repository<UserFlag>,
  ) {}

  async getRanking(limit = 50): Promise<RankingEntry[]> {
    const results = await this.userFlagRepo
      .createQueryBuilder('uf')
      .innerJoin('uf.user', 'u')
      .innerJoin('uf.flag', 'f')
      .select('u.id', 'userId')
      .addSelect('u.email', 'email')
      .addSelect('SUM(f.points)', 'totalPoints')
      .addSelect('COUNT(uf.id)', 'solvedCount')
      .where('u.is_active = :active', { active: true })
      .groupBy('u.id')
      .addGroupBy('u.email')
      .orderBy('"totalPoints"', 'DESC')
      .limit(limit)
      .getRawMany();

    return results.map((r) => ({
      userId: r.userId,
      email: r.email,
      totalPoints: parseInt(r.totalPoints, 10) || 0,
      solvedCount: parseInt(r.solvedCount, 10) || 0,
    }));
  }
}
