import {
  Controller,
  Get,
  Post,
  UseGuards,
  Res,
  Logger,
  InternalServerErrorException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { VpnService } from './vpn.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';

@ApiTags('VPN')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('vpn')
export class VpnController {
  private readonly logger = new Logger(VpnController.name);

  constructor(private readonly vpnService: VpnService) {}

  @Get('config')
  @ApiOperation({ summary: 'Descargar la configuración .ovpn del usuario' })
  async downloadConfig(
    @CurrentUser('id') userId: string,
    @Res() res: Response,
  ) {
    try {
      const ovpnContent = await this.vpnService.getOvpnConfig(userId);
      res.setHeader('Content-Type', 'application/x-openvpn-profile');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ctf-${userId.slice(0, 8)}.ovpn"`,
      );
      res.send(ovpnContent);
    } catch (err) {
      this.logger.error(`Failed to get VPN config for ${userId}`, err);
      throw new InternalServerErrorException(
        'VPN configuration not available. Make sure your certificate has been generated.',
      );
    }
  }

  @Post('generate')
  @ApiOperation({ summary: 'Generar el certificado de cliente VPN del usuario' })
  async generateCert(@CurrentUser('id') userId: string) {
    try {
      await this.vpnService.generateClientCert(userId);
      return { message: 'VPN certificate generated successfully' };
    } catch (err) {
      this.logger.error(`Failed to generate cert for ${userId}`, err);
      throw new InternalServerErrorException(
        'Failed to generate VPN certificate. The VPN server may not be running.',
      );
    }
  }

  @Get('status')
  @ApiOperation({ summary: 'Estado de la VPN del usuario' })
  async vpnStatus() {
    const available = await this.vpnService.isAvailable();
    return { available };
  }
}
