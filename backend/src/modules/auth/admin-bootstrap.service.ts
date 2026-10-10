import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserRole } from '../../domain/entities/user.entity';
import { LogtoService } from '../../infrastructure/logto/logto.service';

@Injectable()
export class AdminBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly logtoService: LogtoService,
  ) {}

  async onModuleInit(): Promise<void> {
    const adminEmail = process.env.ADMIN_EMAIL?.trim();
    const adminPassword = process.env.ADMIN_PASSWORD?.trim();

    if (!adminEmail || !adminPassword) {
      this.logger.log('Admin bootstrap skipped: ADMIN_EMAIL/ADMIN_PASSWORD not set.');
      return;
    }

    const existing = await this.userRepo.findOne({ where: { email: adminEmail } });
    if (!existing) {
      const logtoId = await this.logtoService.createUser(adminEmail, adminPassword).catch((err) => {
        this.logger.error(`Admin bootstrap could not create Logto identity for ${adminEmail}`, err);
        throw err;
      });
      const user = this.userRepo.create({
        email: adminEmail,
        password_hash: null,
        logto_id: logtoId,
        role: UserRole.ADMIN,
        is_active: true,
      });
      await this.userRepo.save(user);
      this.logger.log(`Admin bootstrap created user: ${adminEmail}`);
      return;
    }

    if (existing.role !== UserRole.ADMIN) {
      existing.role = UserRole.ADMIN;
      await this.userRepo.save(existing);
      this.logger.log(`Admin bootstrap promoted user to admin: ${adminEmail}`);
      return;
    }

    this.logger.log(`Admin bootstrap found existing admin user: ${adminEmail}`);
  }
}
