import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { LabsModule } from './modules/labs/labs.module';
import { FlagsModule } from './modules/flags/flags.module';
import { RankingModule } from './modules/ranking/ranking.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuditModule } from './modules/audit/audit.module';
import { DockerModule } from './infrastructure/docker/docker.module';
import { VpnModule } from './infrastructure/vpn/vpn.module';
import { LabScannerModule } from './infrastructure/lab-scanner/lab-scanner.module';
import { TerminalModule } from './infrastructure/terminal/terminal.module';
import { GeneratorModule } from './modules/generator/generator.module';
import { BitacoraModule } from './modules/bitacora/bitacora.module';
import { KothModule } from './modules/koth/koth.module';
import { CommunityModule } from './modules/community/community.module';
import { NewsModule } from './modules/news/news.module';
import { PromptInjectionModule } from './modules/prompt-injection/prompt-injection.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { MinioStorageModule } from './infrastructure/minio/minio-storage.module';
import { EventsModule } from './modules/events/events.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        host: config.get<string>('DATABASE_HOST') || 'localhost',
        port: parseInt(config.get<string>('DATABASE_PORT') || '5432', 10),
        username: config.get<string>('DATABASE_USER') || 'ctf_user',
        password: config.get<string>('DATABASE_PASSWORD') || 'ctf_secret',
        database: config.get<string>('DATABASE_NAME') || 'ctf_platform',
        entities: [__dirname + '/domain/entities/*.entity{.ts,.js}'],
        synchronize: config.get<string>('NODE_ENV') !== 'production',
      }),
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 30 }]),
    ScheduleModule.forRoot(),
    AuthModule,
    UsersModule,
    LabsModule,
    FlagsModule,
    RankingModule,
    AdminModule,
    AuditModule,
    DockerModule,
    VpnModule,
    LabScannerModule,
    TerminalModule,
    GeneratorModule,
    BitacoraModule,
    KothModule,
    CommunityModule,
    NewsModule,
    PromptInjectionModule,
    PaymentsModule,
    MinioStorageModule,
    EventsModule,
  ],
})
export class AppModule { }



