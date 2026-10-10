import { IsString, IsOptional, IsDateString, IsBoolean } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateEventDto {
  @ApiProperty({ example: 'CTF nocturno — forense en vivo' })
  @IsString()
  title!: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ required: false, example: 'forense' })
  @IsString()
  @IsOptional()
  category?: string;

  @ApiProperty({ example: '2026-09-10T20:00:00.000Z' })
  @IsDateString()
  starts_at!: string;

  @ApiProperty({ required: false })
  @IsDateString()
  @IsOptional()
  ends_at?: string;

  @ApiProperty({ required: false, default: true })
  @IsBoolean()
  @IsOptional()
  is_active?: boolean;
}
