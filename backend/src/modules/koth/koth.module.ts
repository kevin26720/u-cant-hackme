import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KothArena } from '../../domain/entities/koth-arena.entity';
import { KothScore } from '../../domain/entities/koth-score.entity';
import { KothControlEvent } from '../../domain/entities/koth-control-event.entity';
import { KothParticipant } from '../../domain/entities/koth-participant.entity';
import { Flag } from '../../domain/entities/flag.entity';
import { KothService } from './koth.service';
import { KothController } from './koth.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      KothArena,
      KothScore,
      KothControlEvent,
      KothParticipant,
      Flag,
    ]),
  ],
  providers: [KothService],
  controllers: [KothController],
  exports: [KothService],
})
export class KothModule {}
