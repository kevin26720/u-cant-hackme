import { Module } from '@nestjs/common';
import { VpnService } from './vpn.service';
import { VpnController } from './vpn.controller';

@Module({
  providers: [VpnService],
  controllers: [VpnController],
  exports: [VpnService],
})
export class VpnModule {}
