import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get('api/status')
  getStatus() {
    return { status: 'ok', service: 'NovaOps Monitor' };
  }

  @Get('api/debug/env')
  getDebugEnv() {
    // Vulnerabilidad CWE-200: Exposición de información sensible
    // Este endpoint publica variables de entorno, incluyendo credenciales.
    return {
      ADMIN_USER: process.env.ADMIN_USER || 'admin',
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'N0va0ps_S3cur3_P@ss_2025!',
    };
  }
}
