import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

import type { AuthenticatedRequest } from '../../../../shared/infrastructure/http/authenticated-user';
import { IS_PUBLIC_ROUTE } from '../../../../shared/infrastructure/http/public.decorator';
import { UnauthenticatedError } from '../../domain/errors/unauthenticated.error';
import { readAccessToken } from '../jwt-access-token-reader';

// Global guard: checks the access token of every route that is not @Public(). Any
// problem with the token (missing, malformed, forged, expired) is the same 401.
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic === true) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = await readAccessToken(this.jwt, request.headers.authorization);

    if (user === undefined) {
      throw new UnauthenticatedError();
    }

    request.user = user;

    return true;
  }
}
