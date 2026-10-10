import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LabTemplate } from '../../domain/entities/lab-template.entity';
import { LabInstance } from '../../domain/entities/lab-instance.entity';
import { UserFlag } from '../../domain/entities/user-flag.entity';
import { UserLabUnlock } from '../../domain/entities/user-lab-unlock.entity';
import { User } from '../../domain/entities/user.entity';
import { LabsService } from './labs.service';
import { LabsController } from './labs.controller';
import { DockerModule } from '../../infrastructure/docker/docker.module';
import { VpnModule } from '../../infrastructure/vpn/vpn.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([LabTemplate, LabInstance, UserFlag, UserLabUnlock, User]),
    DockerModule,
    VpnModule,
  ],
  providers: [LabsService],
  controllers: [LabsController],
  exports: [LabsService],
})
export class LabsModule {}
