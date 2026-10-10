import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventItem } from '../../domain/entities/event.entity';
import { CreateEventDto } from './dto/create-event.dto';

@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(EventItem)
    private readonly eventRepo: Repository<EventItem>,
  ) {}

  list() {
    return this.eventRepo.find({
      where: { is_active: true },
      order: { starts_at: 'ASC' },
    });
  }

  async create(dto: CreateEventDto) {
    const event = this.eventRepo.create({
      ...dto,
      starts_at: new Date(dto.starts_at),
      ends_at: dto.ends_at ? new Date(dto.ends_at) : null,
    });
    return this.eventRepo.save(event);
  }

  async update(id: string, dto: Partial<CreateEventDto>) {
    const event = await this.eventRepo.findOne({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');
    Object.assign(event, {
      ...dto,
      ...(dto.starts_at ? { starts_at: new Date(dto.starts_at) } : {}),
      ...(dto.ends_at ? { ends_at: new Date(dto.ends_at) } : {}),
    });
    return this.eventRepo.save(event);
  }

  async remove(id: string) {
    const event = await this.eventRepo.findOne({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');
    await this.eventRepo.remove(event);
    return { message: 'Event deleted' };
  }
}
