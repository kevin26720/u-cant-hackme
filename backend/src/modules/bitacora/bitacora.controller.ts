/**
 * BitacoraController — User-facing endpoints for pentesting logbook.
 */
import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Body,
    Param,
    Query,
    UseGuards,
    Req,
    ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { BitacoraService, CreateEntryDto } from './bitacora.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';

@ApiTags('Bitácora')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('bitacora')
export class BitacoraController {
    constructor(private readonly bitacora: BitacoraService) { }

    @Post('entries')
    @ApiOperation({ summary: 'Create a new bitácora entry' })
    async createEntry(@Req() req: any, @Body() dto: CreateEntryDto) {
        const userId = req.user?.id ?? req.user?.sub;
        return this.bitacora.createEntry(userId, dto);
    }

    @Get('entries')
    @ApiOperation({ summary: 'Get user bitácora entries' })
    async getEntries(
        @Req() req: any,
        @Query('labId') labId?: string,
        @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
    ) {
        const userId = req.user?.id ?? req.user?.sub;
        return this.bitacora.getEntries(userId, {
            labTemplateId: labId,
            limit: limit ?? 100,
        });
    }

    @Get('entries/:id')
    @ApiOperation({ summary: 'Get a single bitácora entry' })
    async getEntry(@Req() req: any, @Param('id') id: string) {
        const userId = req.user?.id ?? req.user?.sub;
        return this.bitacora.getEntry(userId, id);
    }

    @Put('entries/:id')
    @ApiOperation({ summary: 'Update a bitácora entry' })
    async updateEntry(
        @Req() req: any,
        @Param('id') id: string,
        @Body() dto: Partial<CreateEntryDto>,
    ) {
        const userId = req.user?.id ?? req.user?.sub;
        return this.bitacora.updateEntry(userId, id, dto);
    }

    @Delete('entries/:id')
    @ApiOperation({ summary: 'Delete a bitácora entry' })
    async deleteEntry(@Req() req: any, @Param('id') id: string) {
        const userId = req.user?.id ?? req.user?.sub;
        await this.bitacora.deleteEntry(userId, id);
        return { message: 'Entry deleted' };
    }

    @Get('export')
    @ApiOperation({ summary: 'Export full bitácora as Markdown' })
    async exportBitacora(@Req() req: any) {
        const userId = req.user?.id ?? req.user?.sub;
        return this.bitacora.exportBitacora(userId);
    }
}
