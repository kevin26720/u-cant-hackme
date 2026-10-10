import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TemplateReview } from '../../domain/entities/template-review.entity';
import { LabsModule } from '../labs/labs.module';
import { FlagsModule } from '../flags/flags.module';
import { ReviewService } from './review.service';

@Module({
  imports: [TypeOrmModule.forFeature([TemplateReview]), LabsModule, FlagsModule],
  providers: [ReviewService],
  exports: [ReviewService],
})
export class ReviewModule {}
