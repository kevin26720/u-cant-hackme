import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class GeneratorChatMessageDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @ApiProperty({ example: 'Quiero un reto web medium con SQLi.' })
  @IsString()
  content!: string;
}

export class GeneratorChatDto {
  @ApiProperty({ example: 'Genera un reto KoTH web-machine hard con SSRF + privesc.' })
  @IsString()
  message!: string;

  @ApiPropertyOptional({
    type: [GeneratorChatMessageDto],
    description: 'Optional previous turns to keep context in the admin chat.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GeneratorChatMessageDto)
  history?: GeneratorChatMessageDto[];

  @ApiPropertyOptional({
    example: true,
    description: 'If true and the model returns action=generate, queue a generation job immediately.',
  })
  @IsOptional()
  @IsBoolean()
  autoGenerate?: boolean;
}
