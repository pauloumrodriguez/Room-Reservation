import type { Actor } from '../../../shared/domain/actor';
import type { UnitOfWork } from '../../../shared/application/unit-of-work';
import { Company } from '../domain/company';
import { type CompanyUserRole, User } from '../domain/user';
import type { UpcomingBookingsReleaser } from '../application/ports/upcoming-bookings-releaser';

// Test data and fakes shared by the IAM handler tests. tsconfig.build.json keeps the
// testing folders out of the build.
export const CREATED_AT = new Date('2026-11-30T12:00:00Z');
export const NOW = new Date('2026-12-01T12:00:00Z');

export const buildingAdmin: Actor = {
  id: 'building-admin',
  companyId: null,
  role: 'BUILDING_ADMIN',
};
export const acmeAdmin: Actor = { id: 'acme-admin', companyId: 'acme', role: 'COMPANY_ADMIN' };
export const acmeEmployee: Actor = { id: 'acme-ana', companyId: 'acme', role: 'EMPLOYEE' };

export function company(id: string, name: string): Company {
  return Company.create({ id, name, now: CREATED_AT });
}

export function user(id: string, companyId: string, role: CompanyUserRole = 'EMPLOYEE'): User {
  return User.create({
    id,
    companyId,
    name: id,
    email: `${id}@example.com`,
    passwordHash: 'hash',
    role,
    now: CREATED_AT,
  });
}

// Runs the work right away and remembers the company of each transaction. The
// all-or-nothing part is a database matter, covered by the integration tests.
export class RecordingUnitOfWork implements UnitOfWork {
  readonly companies: string[] = [];

  async runInCompany<T>(companyId: string, work: () => Promise<T>): Promise<T> {
    this.companies.push(companyId);

    return await work();
  }
}

export class RecordingBookingsReleaser implements UpcomingBookingsReleaser {
  readonly calls: string[] = [];

  withdrawUpcomingOfCompany(companyId: string, now: Date): Promise<void> {
    this.calls.push(`withdraw company ${companyId} at ${now.toISOString()}`);

    return Promise.resolve();
  }

  releaseUser(userId: string, now: Date): Promise<void> {
    this.calls.push(`release user ${userId} at ${now.toISOString()}`);

    return Promise.resolve();
  }
}
