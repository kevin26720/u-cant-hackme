import { IsString, IsEnum, IsNumber, IsOptional, Min, Max } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Difficulty } from '../../../domain/entities/lab-template.entity';

export class CreateTemplateDto {
  @ApiProperty({ example: 'Basic Web Challenge' })
  @IsString()
  name!: string;

  @ApiProperty({ example: 'Reto web vulnerable a SQL injection', required: false })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ example: 'ctf/basic-web:latest' })
  @IsString()
  docker_image!: string;

  @ApiProperty({ example: 'basic-web', required: false })
  @IsString()
  @IsOptional()
  docker_context?: string;

  @ApiProperty({ enum: Difficulty, example: Difficulty.EASY })
  @IsEnum(Difficulty)
  difficulty!: Difficulty;

  @ApiProperty({ example: 60 })
  @Type(() => Number)
  @IsNumber()
  @Min(5)
  @Max(480)
  max_time_minutes!: number;

  @ApiProperty({ example: 0.5 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(4)
  @IsOptional()
  cpu_limit?: number;

  @ApiProperty({ example: '256m' })
  @IsString()
  @IsOptional()
  memory_limit?: string;

  @ApiProperty({ example: 'web', required: false })
  @IsString()
  @IsOptional()
  category?: string;

  @ApiProperty({ example: 'container', required: false })
  @IsString()
  @IsOptional()
  delivery_mode?: string;

  @ApiProperty({ example: '80', required: false })
  @IsString()
  @IsOptional()
  ports?: string;
}
