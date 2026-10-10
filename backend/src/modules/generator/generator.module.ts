import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GeneratorController } from './generator.controller';
import { ChallengeGeneratorService } from './challenge-generator.service';
import { CveResearchService } from './cve-research.service';
import { LlmService } from './llm.service';
import { GenerationJob } from '../../domain/entities/generation-job.entity';
import { LabTemplate } from '../../domain/entities/lab-template.entity';

@Module({
    imports: [TypeOrmModule.forFeature([GenerationJob, LabTemplate])],
    controllers: [GeneratorController],
    providers: [ChallengeGeneratorService, CveResearchService, LlmService],
    exports: [ChallengeGeneratorService, CveResearchService, LlmService],
})
export class GeneratorModule { }
