import type { IncomingMessage } from 'node:http';

import type { UserRole } from '../../domain/user-role';

// Who is calling, as the access token says. Filled in by the authentication guard.
export interface AuthenticatedUser {
  id: string;
  companyId: string | null;
  role: UserRole;
}

export interface AuthenticatedRequest extends IncomingMessage {
  user?: AuthenticatedUser;
}
