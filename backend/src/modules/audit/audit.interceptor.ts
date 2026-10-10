import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { AuditService } from './audit.service';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly auditService: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();
    const { method, url } = request;
    const userId = request.user?.id;

    return next.handle().pipe(
      tap(() => {
        if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(method)) {
          this.auditService.log(`${method} ${url}`, userId, {
            body: request.body,
            params: request.params,
          });
        }
      }),
    );
  }
}
