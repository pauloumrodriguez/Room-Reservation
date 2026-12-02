import type { Actor } from '../../../shared/domain/actor';
import { CompanyNotFoundError } from '../domain/errors/company-not-found.error';
import { assertCanReachCompany } from './company-reach';

const buildingAdmin: Actor = { id: 'building-admin', companyId: null, role: 'BUILDING_ADMIN' };
const acmeAdmin: Actor = { id: 'admin-1', companyId: 'acme', role: 'COMPANY_ADMIN' };
const acmeEmployee: Actor = { id: 'user-1', companyId: 'acme', role: 'EMPLOYEE' };

describe('assertCanReachCompany', () => {
  it('lets the building admin reach any company', () => {
    expect(() => {
      assertCanReachCompany(buildingAdmin, 'beta');
    }).not.toThrow();
  });

  it.each([acmeAdmin, acmeEmployee])('lets a $role reach their own company', (actor) => {
    expect(() => {
      assertCanReachCompany(actor, 'acme');
    }).not.toThrow();
  });

  it.each([acmeAdmin, acmeEmployee])(
    'answers to a $role as if another company did not exist',
    (actor) => {
      expect(() => {
        assertCanReachCompany(actor, 'beta');
      }).toThrow(CompanyNotFoundError);
    },
  );
});
