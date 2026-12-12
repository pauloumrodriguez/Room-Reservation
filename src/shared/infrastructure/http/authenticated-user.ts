import type { IncomingMessage } from 'node:http';

import type { UserRole } from '../../domain/user-role';

// Who is calling, as the access token says.
export interface AuthenticatedUser {
  id: string;
  companyId: string | null;
  role: UserRole;
}

export interface AuthenticatedRequest extends IncomingMessage {
  // Who the access token proves is calling, on any route, public ones included. Filled
  // in before the request limit, which counts by it; the log names it.
  caller?: AuthenticatedUser;
  // The caller of a route that demands one. Filled in by the authentication guard, and
  // what runs the request inside a tenant: a public route never has it.
  user?: AuthenticatedUser;
}
