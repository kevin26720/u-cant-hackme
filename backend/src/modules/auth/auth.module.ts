import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { GithubStrategy } from './strategies/github.strategy';
import { User } from '../../domain/entities/user.entity';
import { VpnModule } from '../../infrastructure/vpn/vpn.module';
import { LogtoModule } from '../../infrastructure/logto/logto.module';
import { AdminBootstrapService } from './admin-bootstrap.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET', 'dev-jwt-secret'),
        signOptions: {
          expiresIn: config.get<string>('JWT_EXPIRATION', '1h'),
        },
      }),
    }),
    VpnModule,
    LogtoModule,
  ],
  providers: [AuthService, JwtStrategy, GithubStrategy, AdminBootstrapService],
  controllers: [AuthController],
  exports: [AuthService],
})
export class AuthModule {}
