import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

import { isUserRole } from '../../../../shared/domain/user-role';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../../../shared/infrastructure/http/authenticated-user';
import { IS_PUBLIC_ROUTE } from '../../../../shared/infrastructure/http/public.decorator';
import { UnauthenticatedError } from '../../domain/errors/unauthenticated.error';
import type { AccessTokenPayload } from '../jwt-access-token-issuer';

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
    request.user = await this.authenticate(request.headers.authorization);

    return true;
  }

  private async authenticate(authorization: string | undefined): Promise<AuthenticatedUser> {
    const [scheme, token] = authorization?.split(' ') ?? [];

    if (scheme?.toLowerCase() !== 'bearer' || token === undefined || token === '') {
      throw new UnauthenticatedError();
    }

    const payload = await this.jwt.verifyAsync<object>(token).catch(() => undefined);

    if (payload === undefined || !isAccessTokenPayload(payload)) {
      throw new UnauthenticatedError();
    }

    return { id: payload.sub, companyId: payload.companyId, role: payload.role };
  }
}

// A valid signature only proves the token came from this API. The claims are still
// checked, as they will decide what RLS lets the request see.
function isAccessTokenPayload(payload: object): payload is AccessTokenPayload {
  const { sub, role, companyId } = payload as Partial<Record<keyof AccessTokenPayload, unknown>>;

  if (typeof sub !== 'string' || !isUserRole(role)) {
    return false;
  }

  return role === 'BUILDING_ADMIN' ? companyId === null : typeof companyId === 'string';
}
