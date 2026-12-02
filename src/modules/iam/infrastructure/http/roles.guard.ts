import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { UserRole } from '../../../../shared/domain/user-role';
import type { AuthenticatedRequest } from '../../../../shared/infrastructure/http/authenticated-user';
import { ALLOWED_ROLES } from '../../../../shared/infrastructure/http/roles.decorator';
import { ForbiddenActionError } from '../../domain/errors/forbidden-action.error';

// Global guard that runs after AccessTokenGuard: a caller whose role is not in the
// route's @Roles() gets 403 FORBIDDEN_ROLE before the controller runs.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<readonly UserRole[] | undefined>(ALLOWED_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (roles === undefined) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (user === undefined) {
      throw new Error('@Roles() was used on a route without authentication.');
    }

    if (!roles.includes(user.role)) {
      throw new ForbiddenActionError();
    }

    return true;
  }
}
