import { Controller, Post, Get, Body, UseGuards, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { Public } from '../../shared/decorators/public.decorator';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Registrar un nuevo usuario' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Iniciar sesión y obtener un JWT' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Public()
  @Get('github')
  @ApiOperation({ summary: 'Iniciar el flujo OAuth con GitHub (redirige a GitHub)' })
  @UseGuards(AuthGuard('github'))
  githubLogin() {
    return;
  }

  @Public()
  @Get('github/callback')
  @ApiOperation({ summary: 'Callback OAuth de GitHub; redirige al frontend con el token' })
  @UseGuards(AuthGuard('github'))
  async githubCallback(@Req() req: any, @Res() res: Response) {
    const { access_token, user } = await this.authService.oauthResponse(req.user.id);
    const frontendBase = process.env.FRONTEND_URL || 'http://localhost:3000';
    const redirectUrl = new URL('/login', frontendBase);
    redirectUrl.searchParams.set('github_token', access_token);
    redirectUrl.searchParams.set('github_user_id', user.id);
    redirectUrl.searchParams.set('github_email', user.email);
    redirectUrl.searchParams.set('github_role', user.role);
    redirectUrl.searchParams.set('redirect', '/labs');
    return res.redirect(redirectUrl.toString());
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me')
  @ApiOperation({ summary: 'Obtener el perfil del usuario autenticado' })
  me(@CurrentUser('id') userId: string) {
    return this.authService.getProfile(userId);
  }
}
