import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AdminController } from './admin.controller';
import { AdminAuthGuard } from './auth.guard';

@Module({
  controllers: [AppController, AdminController],
  providers: [AdminAuthGuard],
})
export class AppModule {}
