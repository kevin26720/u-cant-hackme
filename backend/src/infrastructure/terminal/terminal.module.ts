import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { TerminalGateway } from './terminal.gateway';
import { LabInstance } from '../../domain/entities/lab-instance.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([LabInstance]),
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'dev-jwt-secret-change-in-prod',
    }),
  ],
  providers: [TerminalGateway],
})
export class TerminalModule {}
