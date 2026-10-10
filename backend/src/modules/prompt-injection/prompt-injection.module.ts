import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PromptInjectionGateway } from './prompt-injection.gateway';
import { GeneratorModule } from '../generator/generator.module';
import { PromptInjectionProgress } from '../../domain/entities/prompt-injection-progress.entity';
import { PromptInjectionProgressService } from './prompt-injection-progress.service';

@Module({
  imports: [JwtModule, GeneratorModule, TypeOrmModule.forFeature([PromptInjectionProgress])],
  providers: [PromptInjectionGateway, PromptInjectionProgressService],
})
export class PromptInjectionModule {}
