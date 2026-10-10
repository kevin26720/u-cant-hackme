import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class StartLabDto {
  @ApiProperty()
  @IsUUID()
  templateId!: string;
}
