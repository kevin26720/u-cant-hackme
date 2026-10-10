import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from '../../domain/entities/audit-log.entity';

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
  ) {}

  async log(
    action: string,
    userId?: string,
    metadata?: Record<string, unknown>,
  ) {
    const entry = this.auditRepo.create({
      action,
      user_id: userId ?? undefined,
      metadata: metadata ?? {},
    });
    await this.auditRepo.save(entry);
  }
}
