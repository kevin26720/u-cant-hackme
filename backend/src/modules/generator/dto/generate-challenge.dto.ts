import { IsString, IsEnum, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class GenerateChallengeDto {
    @ApiProperty({
        example: 'web',
        description: 'CTF category',
        enum: ['web', 'crypto', 'forensics', 'reversing', 'pwn', 'misc', 'network', 'cloud', 'osint', 'ai-ml', 'prompt-injection', 'ics-iot'],
    })
    @IsString()
    category!: string;

    @ApiProperty({
        example: 'medium',
        enum: ['easy', 'medium', 'hard', 'insane'],
    })
    @IsEnum(['easy', 'medium', 'hard', 'insane'] as const)
    difficulty!: 'easy' | 'medium' | 'hard' | 'insane';

    @ApiProperty({
        example: 'ctf',
        enum: ['ctf', 'machine', 'koth'],
        description: 'Challenge type: individual CTF or full machine',
    })
    @IsEnum(['ctf', 'machine'] as const)
    @IsOptional()
    challengeType?: 'ctf' | 'machine' | 'koth' = 'ctf';

    @ApiPropertyOptional({
        example: 'CVE-2024-1234',
        description: 'Specific CVE to base the challenge on',
    })
    @IsString()
    @IsOptional()
    cveId?: string;

    @ApiPropertyOptional({
        example: 'Make it about a banking application',
        description: 'Custom instructions for the AI generator',
    })
    @IsString()
    @IsOptional()
    customPrompt?: string;
}

