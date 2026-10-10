import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsString, Max, Min, MinLength } from 'class-validator';
import { CreateTemplateDto } from '../../labs/dto/create-template.dto';
import { Type } from 'class-transformer';

export class ReviewTemplateDto extends CreateTemplateDto {
  @ApiProperty({ example: 'CTF{reto_aprobado}' })
  @IsString()
  @MinLength(6)
  flag!: string;

  @ApiProperty({ example: 100, minimum: 1, maximum: 10000 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(10000)
  points!: number;
}
