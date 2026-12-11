import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { AuthenticatedRequest } from '../../../../shared/infrastructure/http/authenticated-user';
import { IS_PUBLIC_ROUTE } from '../../../../shared/infrastructure/http/public.decorator';
import { UnauthenticatedError } from '../../domain/errors/unauthenticated.error';

// Global guard: demands a caller on every route that is not @Public(). The access token
// was already read on the way in (identify-caller.middleware.ts), and any problem with
// it (missing, malformed, forged, expired) left the request with nobody: the same 401.
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic === true) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (request.caller === undefined) {
      throw new UnauthenticatedError();
    }

    request.user = request.caller;

    return true;
  }
}
