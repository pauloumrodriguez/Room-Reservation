import type { UserRole } from '../../../shared/domain/user-role';
import type { CompanyUserRole } from '../domain/user';

// A users row seen as a user of a company. The database keeps the BUILDING_ADMIN in
// the same table, with no company; the queries of this module filter by company, so
// one showing up here is a bug, and it stops here instead of going any further.
export function companyUserFields(row: { companyId: string | null; role: UserRole }): {
  companyId: string;
  role: CompanyUserRole;
} {
  if (row.companyId === null || row.role === 'BUILDING_ADMIN') {
    throw new Error('Expected a user of a company, got the BUILDING_ADMIN.');
  }

  return { companyId: row.companyId, role: row.role };
}
