import { Controller, Post, Get, Body, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { FlagsService } from './flags.service';
import { SubmitFlagDto } from './dto/submit-flag.dto';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';

@ApiTags('Flags')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('flags')
export class FlagsController {
  constructor(private readonly flagsService: FlagsService) {}

  @Post('submit')
  @ApiOperation({ summary: 'Enviar una flag para un reto/plantilla' })
  submitFlag(
    @CurrentUser('id') userId: string,
    @Body() dto: SubmitFlagDto,
  ) {
    return this.flagsService.submitFlag(userId, dto.templateId, dto.flag);
  }

  @Get('progress')
  @ApiOperation({ summary: 'Obtener el progreso de flags del usuario autenticado' })
  getProgress(@CurrentUser('id') userId: string) {
    return this.flagsService.getUserProgress(userId);
  }
}
