import { createHash } from 'node:crypto';

import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type {
  NewRefreshToken,
  RefreshTokenRecord,
  RefreshTokenStore,
} from '../application/ports/refresh-token-store';

// The table keeps a SHA-256 of each token, never the token: a copy of the database
// cannot be used to log in. A fast hash is enough here, unlike passwords, because a
// token is 256 random bits and there is nothing to guess.
export class PrismaRefreshTokenStore implements RefreshTokenStore {
  constructor(private readonly database: TenantDatabase) {}

  async save(token: NewRefreshToken): Promise<void> {
    await this.database.anonymousTransaction((tx) =>
      tx.refreshToken.create({ data: toRow(token) }),
    );
  }

  async findByToken(token: string): Promise<RefreshTokenRecord | undefined> {
    const record = await this.database.anonymousTransaction((tx) =>
      tx.refreshToken.findUnique({
        where: { tokenHash: hashOf(token) },
        select: {
          id: true,
          userId: true,
          familyId: true,
          expiresAt: true,
          usedAt: true,
          revokedAt: true,
        },
      }),
    );

    return record ?? undefined;
  }

  // The conditional UPDATE is what settles a race: the second of two requests with
  // the same token waits for the first one's row lock, then finds used_at filled in
  // and updates nothing.
  async rotate(currentId: string, next: NewRefreshToken, now: Date): Promise<boolean> {
    return await this.database.anonymousTransaction(async (tx) => {
      const { count } = await tx.refreshToken.updateMany({
        where: { id: currentId, usedAt: null, revokedAt: null },
        data: { usedAt: now },
      });

      if (count === 0) {
        return false;
      }

      await tx.refreshToken.create({ data: toRow(next) });

      return true;
    });
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    await this.database.anonymousTransaction((tx) =>
      tx.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: now },
      }),
    );
  }

  // Runs as the caller, unlike the methods above: deactivating someone happens inside
  // a unit of work, and the revocation must commit or roll back with it.
  async revokeAllOfUsers(userIds: readonly string[], now: Date): Promise<void> {
    await this.database.transaction((tx) =>
      tx.refreshToken.updateMany({
        where: { userId: { in: [...userIds] }, revokedAt: null },
        data: { revokedAt: now },
      }),
    );
  }
}

function toRow(token: NewRefreshToken) {
  return {
    id: token.id,
    userId: token.userId,
    familyId: token.familyId,
    tokenHash: hashOf(token.token),
    expiresAt: token.expiresAt,
  };
}

function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
