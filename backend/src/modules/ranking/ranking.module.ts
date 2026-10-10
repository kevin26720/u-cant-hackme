import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserFlag } from '../../domain/entities/user-flag.entity';
import { RankingService } from './ranking.service';
import { RankingController } from './ranking.controller';

@Module({
  imports: [TypeOrmModule.forFeature([UserFlag])],
  providers: [RankingService],
  controllers: [RankingController],
})
export class RankingModule {}
