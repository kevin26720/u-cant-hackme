import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventItem } from '../../domain/entities/event.entity';
import { EventsService } from './events.service';
import { EventsController } from './events.controller';

@Module({
  imports: [TypeOrmModule.forFeature([EventItem])],
  providers: [EventsService],
  controllers: [EventsController],
})
export class EventsModule {}
