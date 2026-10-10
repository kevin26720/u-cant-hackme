import { IsString, IsUUID, IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateFlagDto {
  @ApiProperty()
  @IsUUID()
  templateId!: string;

  @ApiProperty({ example: 'CTF{my_secret_flag}' })
  @IsString()
  flag!: string;

  @ApiProperty({ example: 100 })
  @IsNumber()
  @Min(1)
  points!: number;
}
