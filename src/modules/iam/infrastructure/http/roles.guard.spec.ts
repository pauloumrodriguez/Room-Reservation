import type { Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';

import type { UserRole } from '../../../../shared/domain/user-role';
import { Roles } from '../../../../shared/infrastructure/http/roles.decorator';
import { ForbiddenActionError } from '../../domain/errors/forbidden-action.error';
import { RolesGuard } from './roles.guard';

class CompaniesController {
  @Roles('BUILDING_ADMIN')
  create(): string {
    return 'create';
  }

  @Roles('BUILDING_ADMIN', 'COMPANY_ADMIN')
  get(): string {
    return 'get';
  }

  me(): string {
    return 'me';
  }
}

@Roles('COMPANY_ADMIN')
class TeamController {
  invite(): string {
    return 'invite';
  }

  @Roles('EMPLOYEE')
  leave(): string {
    return 'leave';
  }
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  const callAs = (role: UserRole | undefined, controller: Type<object>, route: string): boolean => {
    const user = role === undefined ? undefined : { id: 'user-1', companyId: 'acme', role };
    const handler: unknown = Object.getOwnPropertyDescriptor(
      controller.prototype as object,
      route,
    )?.value;

    if (typeof handler !== 'function') {
      throw new Error(`${controller.name} has no route called ${route}.`);
    }

    return guard.canActivate(new ExecutionContextHost([{ user }], controller, handler));
  };

  it('lets any authenticated user into a route without @Roles', () => {
    expect(callAs('EMPLOYEE', CompaniesController, 'me')).toBe(true);
  });

  it('lets a role that the route lists in', () => {
    expect(callAs('BUILDING_ADMIN', CompaniesController, 'create')).toBe(true);
    expect(callAs('COMPANY_ADMIN', CompaniesController, 'get')).toBe(true);
  });

  it('refuses with FORBIDDEN_ROLE a role that the route does not list', () => {
    expect(() => callAs('COMPANY_ADMIN', CompaniesController, 'create')).toThrow(
      ForbiddenActionError,
    );
    expect(() => callAs('EMPLOYEE', CompaniesController, 'get')).toThrow(ForbiddenActionError);
  });

  it('uses the roles of the controller for a route without its own', () => {
    expect(callAs('COMPANY_ADMIN', TeamController, 'invite')).toBe(true);
    expect(() => callAs('EMPLOYEE', TeamController, 'invite')).toThrow(ForbiddenActionError);
  });

  it('lets the roles of a route replace the ones of its controller', () => {
    expect(callAs('EMPLOYEE', TeamController, 'leave')).toBe(true);
    expect(() => callAs('COMPANY_ADMIN', TeamController, 'leave')).toThrow(ForbiddenActionError);
  });

  // @Roles on a @Public() route is a mistake in the controller; it fails closed.
  it('refuses a route with @Roles when nobody is authenticated', () => {
    expect(() => callAs(undefined, CompaniesController, 'create')).toThrow(
      '@Roles() was used on a route without authentication.',
    );
  });
});
