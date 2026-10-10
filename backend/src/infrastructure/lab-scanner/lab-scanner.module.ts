import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LabTemplate } from '../../domain/entities/lab-template.entity';
import { Flag } from '../../domain/entities/flag.entity';
import { LabScannerService } from './lab-scanner.service';

@Module({
  imports: [TypeOrmModule.forFeature([LabTemplate, Flag])],
  providers: [LabScannerService],
  exports: [LabScannerService],
})
export class LabScannerModule {}
