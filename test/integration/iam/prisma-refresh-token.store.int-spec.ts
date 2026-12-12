import { createHash } from 'node:crypto';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { NewRefreshToken } from '../../../src/modules/iam/application/ports/refresh-token-store';
import { PrismaRefreshTokenStore } from '../../../src/modules/iam/infrastructure/prisma-refresh-token.store';
import { postgresErrorCode } from '../../../src/shared/infrastructure/database/postgres-error-code';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_ADMIN_ID,
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ORGANIZER_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const FAMILY_ID = '40000000-0000-4000-8000-000000000001';
const OTHER_FAMILY_ID = '40000000-0000-4000-8000-000000000002';
const THIRD_FAMILY_ID = '40000000-0000-4000-8000-000000000003';
const EXPIRES_AT = new Date('2026-12-08T12:00:00Z');
const NOW = new Date('2026-12-02T09:00:00Z');
const EARLIER = new Date('2026-12-01T15:00:00Z');

function newToken(number: number, changes: Partial<NewRefreshToken> = {}): NewRefreshToken {
  return {
    id: `50000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
    userId: ACME_ORGANIZER_ID,
    familyId: FAMILY_ID,
    token: `rt_token-number-${String(number)}`,
    expiresAt: EXPIRES_AT,
    ...changes,
  };
}

describe('PrismaRefreshTokenStore', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let store: PrismaRefreshTokenStore;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    store = new PrismaRefreshTokenStore(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('keeps only the SHA-256 hash of the token', async () => {
    const token = newToken(1);

    await store.save(token);

    const rows = await prisma.refreshToken.findMany();
    expect(rows).toEqual([
      expect.objectContaining({
        id: token.id,
        tokenHash: createHash('sha256').update(token.token).digest('hex'),
      }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(token.token);
  });

  it('finds a saved token by its value', async () => {
    const token = newToken(1);
    await store.save(token);

    await expect(store.findByToken(token.token)).resolves.toEqual({
      id: token.id,
      userId: ACME_ORGANIZER_ID,
      familyId: FAMILY_ID,
      expiresAt: EXPIRES_AT,
      usedAt: null,
      revokedAt: null,
    });
  });

  it('finds nothing for a token it never saved', async () => {
    await expect(store.findByToken('rt_made-up')).resolves.toBeUndefined();
  });

  describe('rotate', () => {
    it('marks the current token as used and saves the next one', async () => {
      const current = newToken(1);
      const next = newToken(2);
      await store.save(current);

      await expect(store.rotate(current.id, next, NOW)).resolves.toBe(true);

      await expect(store.findByToken(current.token)).resolves.toMatchObject({ usedAt: NOW });
      await expect(store.findByToken(next.token)).resolves.toMatchObject({ usedAt: null });
    });

    it('refuses a token that was already used, and saves nothing', async () => {
      const current = newToken(1);
      await store.save(current);
      await store.rotate(current.id, newToken(2), EARLIER);

      await expect(store.rotate(current.id, newToken(3), NOW)).resolves.toBe(false);

      await expect(store.findByToken(newToken(3).token)).resolves.toBeUndefined();
      await expect(store.findByToken(current.token)).resolves.toMatchObject({ usedAt: EARLIER });
    });

    it('refuses a revoked token', async () => {
      const current = newToken(1);
      await store.save(current);
      await store.revokeFamily(FAMILY_ID, EARLIER);

      await expect(store.rotate(current.id, newToken(2), NOW)).resolves.toBe(false);
    });

    it('lets only one of two simultaneous rotations of the same token win', async () => {
      const current = newToken(1);
      await store.save(current);

      const results = await Promise.all([
        store.rotate(current.id, newToken(2), NOW),
        store.rotate(current.id, newToken(3), NOW),
      ]);

      expect(results.toSorted()).toEqual([false, true]);
      await expect(prisma.refreshToken.count()).resolves.toBe(2);
    });
  });

  describe('revokeFamily', () => {
    it('revokes the open tokens of the family and leaves the other families alone', async () => {
      await store.save(newToken(1));
      await store.save(newToken(2));
      await store.save(newToken(3, { familyId: OTHER_FAMILY_ID, userId: ACME_GUEST_ID }));

      await store.revokeFamily(FAMILY_ID, NOW);

      await expect(store.findByToken(newToken(1).token)).resolves.toMatchObject({ revokedAt: NOW });
      await expect(store.findByToken(newToken(2).token)).resolves.toMatchObject({ revokedAt: NOW });
      await expect(store.findByToken(newToken(3).token)).resolves.toMatchObject({
        revokedAt: null,
      });
    });

    it('keeps the time of an earlier revocation', async () => {
      await store.save(newToken(1));
      await store.revokeFamily(FAMILY_ID, EARLIER);

      await store.revokeFamily(FAMILY_ID, NOW);

      await expect(store.findByToken(newToken(1).token)).resolves.toMatchObject({
        revokedAt: EARLIER,
      });
    });
  });

  describe('a family', () => {
    const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

    it('revokes a token rotated into the family while the revocation waited', async () => {
      const current = newToken(1);
      const next = newToken(2);
      await store.save(current);

      // Holds back the insert of the next token: an open transaction already inserted a
      // row with the same hash, so the unique index makes the rotation wait for it.
      const blockerDone = gate();
      let blocking = false;
      const blocker = prisma
        .$transaction(async (tx) => {
          await tx.refreshToken.create({
            data: {
              id: newToken(9).id,
              userId: ACME_GUEST_ID,
              familyId: OTHER_FAMILY_ID,
              tokenHash: hashOf(next.token),
              expiresAt: EXPIRES_AT,
            },
          });
          blocking = true;
          await blockerDone.opened;
          throw new Error('Rolled back on purpose.');
        })
        .catch(() => undefined);
      await waitUntil(() => blocking);

      const rotation = store.rotate(current.id, next, NOW);
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      // A copy of the current token comes back at this moment: the whole family goes.
      const revocation = store.revokeFamily(FAMILY_ID, NOW);
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 2);

      blockerDone.open();
      await blocker;
      await expect(rotation).resolves.toBe(true);
      await revocation;

      await expect(
        prisma.refreshToken.findMany({
          where: { familyId: FAMILY_ID },
          select: { id: true, revokedAt: true },
          orderBy: { id: 'asc' },
        }),
      ).resolves.toEqual([
        { id: current.id, revokedAt: NOW },
        { id: next.id, revokedAt: NOW },
      ]);
    });
  });

  // The sessions of a user end with the command that deactivates them, inside its unit of work.
  const revokeAs = (tenant: Tenant, userIds: string[]): Promise<void> =>
    context.run(tenant, () => database.run(() => store.revokeAllOfUsers(userIds, NOW)));

  describe('revokeAllOfUsers', () => {
    it('revokes every open token of the users, in any family', async () => {
      await store.save(newToken(1));
      await store.save(newToken(2, { familyId: OTHER_FAMILY_ID }));
      await store.save(newToken(3, { familyId: THIRD_FAMILY_ID, userId: ACME_GUEST_ID }));

      await revokeAs(BUILDING_ADMIN, [ACME_ORGANIZER_ID]);

      await expect(store.findByToken(newToken(1).token)).resolves.toMatchObject({ revokedAt: NOW });
      await expect(store.findByToken(newToken(2).token)).resolves.toMatchObject({ revokedAt: NOW });
      await expect(store.findByToken(newToken(3).token)).resolves.toMatchObject({
        revokedAt: null,
      });
    });

    it('keeps the time of an earlier revocation', async () => {
      await store.save(newToken(1));
      await store.revokeFamily(FAMILY_ID, EARLIER);

      await revokeAs(BUILDING_ADMIN, [ACME_ORGANIZER_ID]);

      await expect(store.findByToken(newToken(1).token)).resolves.toMatchObject({
        revokedAt: EARLIER,
      });
    });
  });

  // The handlers decide who may deactivate whom. The policy of refresh_tokens is the
  // second wall: a tenant only reaches the sessions of the users it may deactivate.
  describe('revokeAllOfUsers, with Row-Level Security behind it', () => {
    // An employee of Acme, an employee of Beta and the admin of Acme, in the order of their ids.
    const EVERYONE = [ACME_ORGANIZER_ID, BETA_ORGANIZER_ID, ACME_ADMIN_ID];

    beforeEach(async () => {
      await store.save(newToken(1));
      await store.save(newToken(2, { familyId: OTHER_FAMILY_ID, userId: ACME_ADMIN_ID }));
      await store.save(newToken(3, { familyId: THIRD_FAMILY_ID, userId: BETA_ORGANIZER_ID }));
    });

    const usersWithRevokedSessions = async (): Promise<string[]> =>
      (
        await prisma.refreshToken.findMany({
          where: { revokedAt: { not: null } },
          select: { userId: true },
          orderBy: { userId: 'asc' },
        })
      ).map((token) => token.userId);

    const revokeEveryoneAs = (tenant: Tenant): Promise<void> => revokeAs(tenant, EVERYONE);

    it('lets the BUILDING_ADMIN end the sessions of anyone', async () => {
      await revokeEveryoneAs(BUILDING_ADMIN);

      await expect(usersWithRevokedSessions()).resolves.toEqual(EVERYONE);
    });

    it('lets a company admin end only the sessions of the employees of the company', async () => {
      await revokeEveryoneAs(ACME_ADMIN);

      await expect(usersWithRevokedSessions()).resolves.toEqual([ACME_ORGANIZER_ID]);
    });

    it('lets an employee end no session, not even of a colleague', async () => {
      await revokeEveryoneAs({ ...ACME_EMPLOYEE, userId: ACME_GUEST_ID });

      await expect(usersWithRevokedSessions()).resolves.toEqual([]);
    });

    it('never lets a tenant bring a revoked session back', async () => {
      await revokeEveryoneAs(BUILDING_ADMIN);

      const refusal = await context
        .run(BUILDING_ADMIN, () =>
          database.run(() =>
            database.transaction((tx) =>
              tx.refreshToken.updateMany({
                where: { userId: ACME_ORGANIZER_ID },
                data: { revokedAt: null },
              }),
            ),
          ),
        )
        .catch((error: unknown) => error);

      expect(postgresErrorCode(refusal)).toBe('42501');
      await expect(usersWithRevokedSessions()).resolves.toEqual(EVERYONE);
    });
  });
});
