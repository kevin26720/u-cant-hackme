import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserRole } from '../../domain/entities/user.entity';
import { VpnService } from '../../infrastructure/vpn/vpn.service';
import { LogtoService } from '../../infrastructure/logto/logto.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly vpnService: VpnService,
    private readonly logtoService: LogtoService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.userRepo.findOne({
      where: { email: dto.email },
    });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    // Logto is the credential store now — it owns the password (and
    // enforces the email being unique on its side too). Nothing else
    // downstream (VPN, labs, admin, ranking) needed to change: this app's
    // own `users` row still exists with its own uuid, just without a
    // local password hash, linked by `logto_id`.
    const logtoId = await this.logtoService.createUser(dto.email, dto.password);

    const user = this.userRepo.create({
      email: dto.email,
      password_hash: null,
      logto_id: logtoId,
      role: UserRole.USER,
      box_credits: 400,
    });
    await this.userRepo.save(user);

    // Generate VPN certificate for the new user (non-blocking)
    this.vpnService.generateClientCert(user.id).catch((err) => {
      this.logger.warn(
        `VPN cert generation failed for ${user.id} — user can retry via /vpn/generate`,
        err,
      );
    });

    return { message: 'Registration successful' };
  }

  async login(dto: LoginDto) {
    const user = await this.userRepo.findOne({
      where: { email: dto.email },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (!user.is_active) {
      throw new UnauthorizedException('Account deactivated');
    }
    if (!user.logto_id) {
      throw new UnauthorizedException(
        user.password_hash ? 'This account predates Logto — ask an admin to migrate it' : 'This account uses GitHub sign-in',
      );
    }

    // Throws UnauthorizedException itself on a bad password.
    await this.logtoService.verifyCredentials(dto.email, dto.password);

    return this.oauthResponse(user.id);
  }

  async loginWithGithub(input: {
    githubId: string;
    email: string;
    username: string | null;
  }) {
    let user = await this.userRepo.findOne({ where: { github_id: input.githubId } });

    if (!user) {
      user = await this.userRepo.findOne({ where: { email: input.email } });
    }

    if (!user) {
      user = this.userRepo.create({
        email: input.email,
        password_hash: null,
        role: UserRole.USER,
        box_credits: 400,
        auth_provider: 'github',
        github_id: input.githubId,
        github_username: input.username,
      });
      await this.userRepo.save(user);
      const createdUserId = user.id;

      this.vpnService.generateClientCert(createdUserId).catch((err) => {
        this.logger.warn(
          `VPN cert generation failed for OAuth user ${createdUserId} — user can retry via /vpn/generate`,
          err,
        );
      });
    } else {
      user.github_id = user.github_id ?? input.githubId;
      user.github_username = input.username ?? user.github_username;
      user.auth_provider = 'github';
      await this.userRepo.save(user);
    }

    if (!user.is_active) {
      throw new UnauthorizedException('Account deactivated');
    }

    return user;
  }

  private async buildAuthResponse(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const payload = { sub: user.id, email: user.email };
    const access_token = this.jwtService.sign(payload);

    return {
      access_token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    };
  }

  async oauthResponse(userId: string) {
    return this.buildAuthResponse(userId);
  }

  async getProfile(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      is_active: user.is_active,
      box_credits: user.box_credits,
      created_at: user.created_at,
    };
  }
}
