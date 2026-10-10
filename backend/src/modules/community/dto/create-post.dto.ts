import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreatePostDto {
  @ApiProperty({ example: 'Nueva técnica de bypass JWT en laboratorios CTF' })
  @IsString()
  @MinLength(5)
  @MaxLength(140)
  title!: string;

  @ApiProperty({ example: 'Comparto hallazgos sobre validación insegura en JWT...' })
  @IsString()
  @MinLength(10)
  @MaxLength(8000)
  content!: string;

  @ApiPropertyOptional({ example: ['jwt', 'web', 'auth'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];
}
