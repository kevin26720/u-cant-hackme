import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateCommentDto {
  @ApiProperty({ example: 'Excelente aporte, probaste con token sin firma?' })
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  content!: string;
}
