import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class CreateKothArenaDto {
  @ApiProperty({ example: 'KoTH Web Arena 01' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ example: 'lab-template-uuid' })
  @IsOptional()
  @IsString()
  templateId?: string;

  @ApiPropertyOptional({ example: 60, minimum: 10 })
  @IsOptional()
  @IsInt()
  @Min(10)
  scoreIntervalSeconds?: number;

  @ApiPropertyOptional({ example: 10, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  pointsPerInterval?: number;
}
