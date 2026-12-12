import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaAuthUserReader } from '../../../src/modules/iam/infrastructure/prisma-auth-user-reader';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_FORMER_EMPLOYEE_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const UNKNOWN_USER_ID = '20000000-0000-4000-8000-000000000099';

// Login and refresh run with no tenant: the reader must work outside any context.
describe('PrismaAuthUserReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let users: PrismaAuthUserReader;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    users = new PrismaAuthUserReader(new TenantDatabase(api, new TenantContext()));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await prisma.company.update({
      where: { id: BETA_ID },
      data: { isActive: false, deactivatedAt: new Date('2026-11-15T12:00:00Z') },
    });
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  describe('findByEmail', () => {
    it('finds the user whatever the case of the email, with the password hash', async () => {
      await expect(users.findByEmail('ANA.Acme@example.com')).resolves.toEqual({
        id: ACME_ORGANIZER_ID,
        companyId: ACME_ID,
        role: 'EMPLOYEE',
        isActive: true,
        passwordHash: 'not-a-real-hash',
      });
    });

    it('finds the BUILDING_ADMIN, who belongs to no company', async () => {
      await expect(users.findByEmail('building.admin@example.com')).resolves.toMatchObject({
        id: BUILDING_ADMIN_ID,
        companyId: null,
        role: 'BUILDING_ADMIN',
        isActive: true,
      });
    });

    it('finds nothing for an unknown email', async () => {
      await expect(users.findByEmail('nobody@example.com')).resolves.toBeUndefined();
    });

    it('reports a deactivated user as inactive', async () => {
      await expect(users.findByEmail('davi.acme@example.com')).resolves.toMatchObject({
        id: ACME_FORMER_EMPLOYEE_ID,
        isActive: false,
      });
    });

    it('reports the user of a deactivated company as inactive', async () => {
      await expect(users.findByEmail('eva.beta@example.com')).resolves.toMatchObject({
        id: BETA_ORGANIZER_ID,
        isActive: false,
      });
    });
  });

  describe('findById', () => {
    it('finds the user, without the password hash', async () => {
      await expect(users.findById(ACME_ORGANIZER_ID)).resolves.toEqual({
        id: ACME_ORGANIZER_ID,
        companyId: ACME_ID,
        role: 'EMPLOYEE',
        isActive: true,
      });
    });

    it('reports the user of a deactivated company as inactive', async () => {
      await expect(users.findById(BETA_ORGANIZER_ID)).resolves.toMatchObject({ isActive: false });
    });

    it('finds nothing for an unknown id', async () => {
      await expect(users.findById(UNKNOWN_USER_ID)).resolves.toBeUndefined();
    });
  });
});
