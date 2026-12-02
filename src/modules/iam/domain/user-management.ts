import type { UserRole } from '../../../shared/domain/user-role';

// Who may create or deactivate whom. No role manages a BUILDING_ADMIN: that account
// only comes from the seed.
const MANAGED_ROLES: Readonly<Record<UserRole, readonly UserRole[]>> = {
  BUILDING_ADMIN: ['COMPANY_ADMIN', 'EMPLOYEE'],
  COMPANY_ADMIN: ['EMPLOYEE'],
  EMPLOYEE: [],
};

export function canManage(actorRole: UserRole, targetRole: UserRole): boolean {
  return MANAGED_ROLES[actorRole].includes(targetRole);
}
