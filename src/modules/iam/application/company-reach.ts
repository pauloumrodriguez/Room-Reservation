import type { Actor } from '../../../shared/domain/actor';
import { CompanyNotFoundError } from '../domain/errors/company-not-found.error';

// A company admin or an employee only reaches their own company. Any other company
// answers exactly like one that does not exist, so its id reveals nothing.
export function assertCanReachCompany(actor: Actor, companyId: string): void {
  if (actor.role !== 'BUILDING_ADMIN' && actor.companyId !== companyId) {
    throw new CompanyNotFoundError();
  }
}
