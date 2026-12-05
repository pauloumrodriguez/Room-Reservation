import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Tenant } from '../../src/shared/infrastructure/database/tenant-context';

export const ACME_ID = '10000000-0000-4000-8000-000000000001';
export const BETA_ID = '10000000-0000-4000-8000-000000000002';

export const ACME_ORGANIZER_ID = '20000000-0000-4000-8000-000000000001';
export const ACME_GUEST_ID = '20000000-0000-4000-8000-000000000002';
export const ACME_OTHER_GUEST_ID = '20000000-0000-4000-8000-000000000003';
export const ACME_FORMER_EMPLOYEE_ID = '20000000-0000-4000-8000-000000000004';
export const BETA_ORGANIZER_ID = '20000000-0000-4000-8000-000000000005';
export const BUILDING_ADMIN_ID = '20000000-0000-4000-8000-000000000006';
export const ACME_ADMIN_ID = '20000000-0000-4000-8000-000000000007';

export const MAIN_ROOM_ID = '30000000-0000-4000-8000-000000000001';
export const SMALL_ROOM_ID = '30000000-0000-4000-8000-000000000002';
export const CLOSED_ROOM_ID = '30000000-0000-4000-8000-000000000003';

// The callers of the tests are seeded people: every tenant transaction checks that its
// caller still exists and is active, with the role and the company the tenant claims.
export const ACME_EMPLOYEE: Tenant = {
  userId: ACME_ORGANIZER_ID,
  companyId: ACME_ID,
  role: 'EMPLOYEE',
};
export const BETA_EMPLOYEE: Tenant = {
  userId: BETA_ORGANIZER_ID,
  companyId: BETA_ID,
  role: 'EMPLOYEE',
};
export const ACME_ADMIN: Tenant = {
  userId: ACME_ADMIN_ID,
  companyId: ACME_ID,
  role: 'COMPANY_ADMIN',
};
export const BUILDING_ADMIN: Tenant = {
  userId: BUILDING_ADMIN_ID,
  companyId: null,
  role: 'BUILDING_ADMIN',
};

// Two companies, their people (Alice is the admin of Acme) and three rooms. Written as
// the superuser, so RLS does not apply.
export async function seedBuilding(prisma: PrismaClient): Promise<void> {
  await prisma.company.createMany({
    data: [
      { id: ACME_ID, name: 'Acme' },
      { id: BETA_ID, name: 'Beta' },
    ],
  });

  const deactivatedAt = new Date('2026-11-01T12:00:00Z');
  const user = (id: string, companyId: string | null, name: string) => ({
    id,
    companyId,
    name,
    email: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
    passwordHash: 'not-a-real-hash',
    role: companyId === null ? ('BUILDING_ADMIN' as const) : ('EMPLOYEE' as const),
  });

  await prisma.user.createMany({
    data: [
      user(ACME_ORGANIZER_ID, ACME_ID, 'Ana Acme'),
      user(ACME_GUEST_ID, ACME_ID, 'Bruno Acme'),
      user(ACME_OTHER_GUEST_ID, ACME_ID, 'Carla Acme'),
      { ...user(ACME_FORMER_EMPLOYEE_ID, ACME_ID, 'Davi Acme'), isActive: false, deactivatedAt },
      user(BETA_ORGANIZER_ID, BETA_ID, 'Eva Beta'),
      user(BUILDING_ADMIN_ID, null, 'Building Admin'),
      { ...user(ACME_ADMIN_ID, ACME_ID, 'Alice Admin'), role: 'COMPANY_ADMIN' as const },
    ],
  });

  await prisma.room.createMany({
    data: [
      { id: MAIN_ROOM_ID, name: 'Main', capacity: 8 },
      { id: SMALL_ROOM_ID, name: 'Small', capacity: 4 },
      { id: CLOSED_ROOM_ID, name: 'Closed', capacity: 6, isActive: false },
    ],
  });
}
