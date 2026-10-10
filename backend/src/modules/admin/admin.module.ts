import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from '../../domain/entities/audit-log.entity';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';
import { LabsModule } from '../labs/labs.module';
import { UsersModule } from '../users/users.module';
import { FlagsModule } from '../flags/flags.module';
import { VpnModule } from '../../infrastructure/vpn/vpn.module';
import { ReviewModule } from '../review/review.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuditLog]),
    LabsModule,
    UsersModule,
    FlagsModule,
    VpnModule,
    ReviewModule,
  ],
  providers: [AdminService],
  controllers: [AdminController],
})
export class AdminModule {}
