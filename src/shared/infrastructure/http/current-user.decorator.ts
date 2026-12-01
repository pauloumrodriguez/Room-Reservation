import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

import type { AuthenticatedRequest, AuthenticatedUser } from './authenticated-user';

// The caller of a protected route. On a @Public() route there is nobody to return,
// which is a mistake in the controller, not in the request.
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (user === undefined) {
      throw new Error('@CurrentUser() was used on a route without authentication.');
    }

    return user;
  },
);
