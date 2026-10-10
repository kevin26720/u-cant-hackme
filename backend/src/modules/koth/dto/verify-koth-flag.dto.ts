import { IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class VerifyKothFlagDto {
  @ApiProperty({ example: 'CTF{arena_control_verified}' })
  @IsString()
  flag!: string;
}