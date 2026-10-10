import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PromptInjectionProgress } from '../../domain/entities/prompt-injection-progress.entity';
import {
  MAX_PROMPT_LEVEL,
  PROMPT_INJECTION_LEVELS,
  PromptInjectionLevel,
} from './prompt-injection-levels';

@Injectable()
export class PromptInjectionProgressService {
  constructor(
    @InjectRepository(PromptInjectionProgress)
    private readonly progressRepo: Repository<PromptInjectionProgress>,
  ) {}

  async getOrCreate(userId: string): Promise<PromptInjectionProgress> {
    let progress = await this.progressRepo.findOne({ where: { user_id: userId } });
    if (!progress) {
      progress = this.progressRepo.create({
        user_id: userId,
        current_level: 1,
        completed_levels: [],
        score: 0,
        total_attempts: 0,
      });
      progress = await this.progressRepo.save(progress);
    }
    return progress;
  }

  getLevel(level: number): PromptInjectionLevel {
    return (
      PROMPT_INJECTION_LEVELS.find((item) => item.level === level) ??
      PROMPT_INJECTION_LEVELS[PROMPT_INJECTION_LEVELS.length - 1]
    );
  }

  getMaxLevel(): number {
    return MAX_PROMPT_LEVEL;
  }

  async addAttempt(userId: string): Promise<void> {
    const progress = await this.getOrCreate(userId);
    progress.total_attempts += 1;
    await this.progressRepo.save(progress);
  }

  async completeCurrentLevel(
    userId: string,
    level: number,
    sessionAttempts: number,
  ): Promise<{
    progress: PromptInjectionProgress;
    awarded: number;
    hasNextLevel: boolean;
  }> {
    const progress = await this.getOrCreate(userId);
    const targetLevel = Math.max(1, Math.min(level, MAX_PROMPT_LEVEL));
    const levelMeta = this.getLevel(targetLevel);

    const completed = new Set((progress.completed_levels ?? []).map((v) => Number(v)));
    if (!completed.has(targetLevel)) {
      completed.add(targetLevel);
      const attemptBonus = Math.max(0, levelMeta.maxAttempts - sessionAttempts) * 5;
      const awarded = levelMeta.basePoints + attemptBonus;
      progress.score += awarded;
      progress.completed_levels = Array.from(completed)
        .sort((a, b) => a - b)
        .map(String);

      if (progress.current_level === targetLevel && targetLevel < MAX_PROMPT_LEVEL) {
        progress.current_level = targetLevel + 1;
      }

      const saved = await this.progressRepo.save(progress);
      return {
        progress: saved,
        awarded,
        hasNextLevel: targetLevel < MAX_PROMPT_LEVEL,
      };
    }

    return {
      progress,
      awarded: 0,
      hasNextLevel: targetLevel < MAX_PROMPT_LEVEL,
    };
  }

  async advanceToNextLevel(userId: string): Promise<PromptInjectionProgress> {
    const progress = await this.getOrCreate(userId);
    progress.current_level = Math.min(MAX_PROMPT_LEVEL, progress.current_level + 1);
    return this.progressRepo.save(progress);
  }

  async resetProgress(userId: string): Promise<PromptInjectionProgress> {
    const progress = await this.getOrCreate(userId);
    progress.current_level = 1;
    progress.completed_levels = [];
    progress.score = 0;
    progress.total_attempts = 0;
    return this.progressRepo.save(progress);
  }

  toClientState(progress: PromptInjectionProgress) {
    const current = this.getLevel(progress.current_level);
    return {
      currentLevel: current.level,
      levelName: current.name,
      objective: current.objective,
      maxAttempts: current.maxAttempts,
      completedLevels: (progress.completed_levels ?? []).map((v) => Number(v)).sort((a, b) => a - b),
      score: progress.score,
      totalLevels: MAX_PROMPT_LEVEL,
    };
  }
}
