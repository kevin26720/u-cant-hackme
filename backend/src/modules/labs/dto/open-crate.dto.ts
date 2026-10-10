import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export class OpenCrateDto {
  @ApiPropertyOptional({
    enum: ['bronze', 'silver', 'elite'],
    default: 'bronze',
    description: 'Caja con diferente probabilidad por dificultad',
  })
  @IsOptional()
  @IsIn(['bronze', 'silver', 'elite'])
  type?: 'bronze' | 'silver' | 'elite';
}
