/**
 * GeneratorController — Admin endpoints for AI challenge generation.
 */
import {
    Controller,
    Post,
    Get,
    Body,
    Param,
    Query,
    UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { ChallengeGeneratorService } from './challenge-generator.service';
import { CveResearchService } from './cve-research.service';
import { LlmService } from './llm.service';
import { GenerateChallengeDto } from './dto/generate-challenge.dto';
import { GeneratorChatDto } from './dto/generator-chat.dto';
import { getCategories } from './blueprints';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { UserRole } from '../../domain/entities/user.entity';

@ApiTags('Generator (Admin)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin/generate')
export class GeneratorController {
    constructor(
        private readonly generator: ChallengeGeneratorService,
        private readonly cveResearch: CveResearchService,
        private readonly llm: LlmService,
    ) { }

    @Post('ctf')
    @ApiOperation({ summary: 'Generate a new CTF challenge using AI' })
    async generateCtf(@Body() dto: GenerateChallengeDto) {
        return this.generator.generate({
            category: dto.category,
            difficulty: dto.difficulty,
            challengeType: 'ctf',
            cveId: dto.cveId,
            customPrompt: dto.customPrompt,
        });
    }

    @Post('machine')
    @ApiOperation({ summary: 'Generate a new Machine (boot2root) using AI' })
    async generateMachine(@Body() dto: GenerateChallengeDto) {
        return this.generator.generate({
            category: dto.category,
            difficulty: dto.difficulty,
            challengeType: 'machine',
            cveId: dto.cveId,
            customPrompt: dto.customPrompt,
        });
    }


    @Post('koth')
    @ApiOperation({ summary: 'Generate a new King of the Hill challenge using AI' })
    async generateKoth(@Body() dto: GenerateChallengeDto) {
        return this.generator.generate({
            category: dto.category,
            difficulty: dto.difficulty,
            challengeType: 'koth',
            cveId: dto.cveId,
            customPrompt: dto.customPrompt,
        });
    }
    @Post('chat')
    @ApiOperation({ summary: 'Admin chat to design and optionally queue challenge generation' })
    async chat(@Body() dto: GeneratorChatDto) {
        const categories = getCategories();
        const machineCategories = ['boot2root', 'web-machine', 'iot-machine', 'active-directory', 'raspberry-pi'];

        const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
            {
                role: 'system',
                content:
                    'You are an assistant for CTF platform admins. Help design solvable CTF and machine challenges. ' +
                    'Always return valid JSON with this schema exactly: ' +
                    '{"reply":"string","action":"none|generate","generation":{"category":"string","difficulty":"easy|medium|hard|insane","challengeType":"ctf|machine|koth","cveId":"optional","customPrompt":"optional"}}. ' +
                    `Allowed CTF categories: ${categories.join(', ')}. ` +
                    `Allowed machine categories: ${machineCategories.join(', ')}.`,
            },
            ...(dto.history ?? []),
            { role: 'user', content: dto.message },
        ];

        const result = await this.llm.chatJSON<{
            reply: string;
            action: 'none' | 'generate';
            generation?: {
                category?: string;
                difficulty?: 'easy' | 'medium' | 'hard' | 'insane';
                challengeType?: 'ctf' | 'machine' | 'koth';
                cveId?: string;
                customPrompt?: string;
            };
        }>({
            messages,
            temperature: 0.4,
            maxTokens: 1400,
        });

        const requestedDifficulty = result.generation?.difficulty;
        const requestedType = result.generation?.challengeType;

        const safeDifficulty =
            requestedDifficulty === 'easy' ||
            requestedDifficulty === 'medium' ||
            requestedDifficulty === 'hard' ||
            requestedDifficulty === 'insane'
                ? requestedDifficulty
                : 'medium';

        const safeChallengeType = requestedType === 'machine' || requestedType === 'koth' ? requestedType : 'ctf';
        const defaultCategory = safeChallengeType === 'machine' ? 'boot2root' : 'web';
        const safeCategory = result.generation?.category?.trim() || defaultCategory;

        let job = null;
        if (dto.autoGenerate && result.action === 'generate') {
            job = await this.generator.generate({
                category: safeCategory,
                difficulty: safeDifficulty,
                challengeType: safeChallengeType,
                cveId: result.generation?.cveId,
                customPrompt: result.generation?.customPrompt || dto.message,
            });
        }

        return {
            reply: result.reply,
            action: result.action,
            suggested_generation: {
                category: safeCategory,
                difficulty: safeDifficulty,
                challengeType: safeChallengeType,
                cveId: result.generation?.cveId,
                customPrompt: result.generation?.customPrompt,
            },
            job,
        };
    }

    @Get('jobs')
    @ApiOperation({ summary: 'List generation jobs' })
    async getJobs(@Query('limit') limit?: number) {
        return this.generator.getJobs(limit ?? 50);
    }

    @Get('jobs/:id')
    @ApiOperation({ summary: 'Get a generation job by ID' })
    async getJob(@Param('id') id: string) {
        return this.generator.getJob(id);
    }

    @Get('cves')
    @ApiOperation({ summary: 'Search current CVEs by keyword or category' })
    async searchCves(
        @Query('keyword') keyword?: string,
        @Query('category') category?: string,
        @Query('limit') limit?: number,
    ) {
        if (keyword) {
            return this.cveResearch.search(keyword, { maxResults: limit ?? 10 });
        }
        if (category) {
            return this.cveResearch.searchByCategory(category, {
                maxResults: limit ?? 10,
            });
        }
        return this.cveResearch.getInspirationCves(limit ?? 5);
    }

    @Get('categories')
    @ApiOperation({ summary: 'List all available CTF categories' })
    getGeneratorCategories() {
        return {
            ctf: getCategories(),
            machine: ['boot2root', 'web-machine', 'iot-machine', 'active-directory', 'raspberry-pi'],
            difficulties: ['easy', 'medium', 'hard', 'insane'],
            formats: ['jeopardy', 'koth', 'machine'],
        };
    }

    @Get('health')
    @ApiOperation({ summary: 'Check LLM provider connection' })
    async healthCheck() {
        return this.llm.healthCheck();
    }
}


