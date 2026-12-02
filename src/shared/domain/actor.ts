import type { UserRole } from './user-role';

// Who is acting, as the access token says. The application layer receives it from
// the controller and passes it on, so the rules can depend on who is asking.
export interface Actor {
  id: string;
  companyId: string | null;
  role: UserRole;
}
