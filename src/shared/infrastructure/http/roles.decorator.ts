import { SetMetadata } from '@nestjs/common';

import type { UserRole } from '../../domain/user-role';

export const ALLOWED_ROLES = 'allowedRoles';

// Limits a route, or every route of a controller, to the roles listed. A route without
// it is open to anyone with a valid access token, like GET /me. Rules that depend on
// the data, such as "only their own company", stay in the application and the domain.
export const Roles = (
  ...roles: readonly [UserRole, ...UserRole[]]
): MethodDecorator & ClassDecorator => SetMetadata(ALLOWED_ROLES, roles);
