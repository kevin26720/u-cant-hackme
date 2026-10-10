import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { RankingService } from './ranking.service';
import { Public } from '../../shared/decorators/public.decorator';

@ApiTags('Ranking')
@Controller('ranking')
export class RankingController {
  constructor(private readonly rankingService: RankingService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Obtener el ranking global (público)' })
  getRanking(@Query('limit') limit?: string) {
    return this.rankingService.getRanking(limit ? parseInt(limit, 10) : 50);
  }
}
