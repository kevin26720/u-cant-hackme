import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { Difficulty } from '../../../domain/entities/lab-template.entity';

function toOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export class UploadMachineTemplateDto {
  @ApiProperty({ example: 'Forensic Machine Alpha' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ enum: Difficulty, example: Difficulty.MEDIUM })
  @IsEnum(Difficulty)
  @IsOptional()
  difficulty?: Difficulty;

  @ApiPropertyOptional({ example: 60 })
  @Type(() => Number)
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber()
  @Min(5)
  @Max(480)
  @IsOptional()
  max_time_minutes?: number;

  @ApiPropertyOptional({ example: 0.5 })
  @Type(() => Number)
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber()
  @Min(0.1)
  @Max(4)
  @IsOptional()
  cpu_limit?: number;

  @ApiPropertyOptional({ example: '256m' })
  @IsString()
  @IsOptional()
  memory_limit?: string;

  @ApiPropertyOptional({ example: 'web-machine-alpha' })
  @IsString()
  @IsOptional()
  context_slug?: string;

  @ApiPropertyOptional({ example: '80' })
  @IsString()
  @IsOptional()
  ports?: string;
}
