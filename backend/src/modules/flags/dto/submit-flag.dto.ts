import { IsString, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SubmitFlagDto {
  @ApiProperty()
  @IsUUID()
  templateId!: string;

  @ApiProperty({ example: 'CTF{example_flag}' })
  @IsString()
  flag!: string;
}
