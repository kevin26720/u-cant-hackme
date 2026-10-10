import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export class CreateMockCheckoutDto {
  @ApiProperty({ enum: ['starter', 'pro', 'elite'], example: 'starter' })
  @IsIn(['starter', 'pro', 'elite'])
  planId!: 'starter' | 'pro' | 'elite';
}
