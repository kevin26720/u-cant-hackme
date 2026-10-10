import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../domain/entities/user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
  ) {}

  async findAll() {
    const users = await this.userRepo.find({
      select: ['id', 'email', 'role', 'is_active', 'created_at'],
      order: { created_at: 'DESC' },
    });
    return users;
  }

  async findById(id: string) {
    const user = await this.userRepo.findOne({
      where: { id },
      select: ['id', 'email', 'role', 'is_active', 'created_at'],
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async toggleActive(id: string) {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    user.is_active = !user.is_active;
    await this.userRepo.save(user);
    return { id: user.id, is_active: user.is_active };
  }
}
