import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { Strategy, Profile } from 'passport-github2';
import { AuthService } from '../auth.service';

@Injectable()
export class GithubStrategy extends PassportStrategy(Strategy, 'github') {
  private readonly logger = new Logger(GithubStrategy.name);
  private readonly oauthEnabled: boolean;

  constructor(
    config: ConfigService,
    private readonly authService: AuthService,
  ) {
    const clientID = config.get<string>('GITHUB_CLIENT_ID', '');
    const clientSecret = config.get<string>('GITHUB_CLIENT_SECRET', '');
    const callbackURL = config.get<string>(
      'GITHUB_CALLBACK_URL',
      'http://localhost:4000/api/auth/github/callback',
    );

    const oauthEnabled = Boolean(clientID && clientSecret);

    if (!oauthEnabled) {
      // Strategy can still initialize, but route usage will fail cleanly.
      // This avoids boot failure in environments where OAuth is optional.
      // eslint-disable-next-line no-console
      console.warn('GitHub OAuth is not configured: missing GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET');
    }

    super({
      clientID: clientID || 'oauth-disabled',
      clientSecret: clientSecret || 'oauth-disabled',
      callbackURL,
      scope: ['user:email'],
    });

    this.oauthEnabled = oauthEnabled;
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
  ) {
    if (!this.oauthEnabled) {
      throw new UnauthorizedException('GitHub OAuth is not configured on this server');
    }

    const email = profile.emails?.[0]?.value;

    if (!email) {
      this.logger.warn(`GitHub profile ${profile.id} has no public email`);
      throw new UnauthorizedException(
        'GitHub account must expose an email to sign in',
      );
    }

    return this.authService.loginWithGithub({
      githubId: profile.id,
      email,
      username: profile.username ?? null,
    });
  }
}
