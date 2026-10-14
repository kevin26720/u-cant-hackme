import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Observable } from 'rxjs';

@Injectable()
export class AdminAuthGuard implements CanActivate {
  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];

    if (!authHeader) {
      throw new UnauthorizedException('No autorizado');
    }

    const [type, credentials] = authHeader.split(' ');
    if (type !== 'Basic') {
      throw new UnauthorizedException('Tipo de autenticación no soportado');
    }

    const decoded = Buffer.from(credentials ?? '', 'base64').toString('utf8');
    const [username, password] = decoded.split(':');

    const adminUser = process.env.ADMIN_USER || 'admin';
    const adminPass =
      process.env.ADMIN_PASSWORD || 'N0va0ps_S3cur3_P@ss_2025!';

    if (username === adminUser && password === adminPass) {
      return true;
    }

    throw new UnauthorizedException('Credenciales inválidas');
  }
}
