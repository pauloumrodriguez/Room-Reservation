import type {
  NewRefreshToken,
  RefreshTokenRecord,
  RefreshTokenStore,
} from '../application/ports/refresh-token-store';

// For the handler tests. Keyed by the token itself: there is no database to protect.
export class InMemoryRefreshTokenStore implements RefreshTokenStore {
  private readonly records = new Map<string, RefreshTokenRecord>();

  save(token: NewRefreshToken): Promise<void> {
    const { token: key, ...fields } = token;

    this.records.set(key, { ...fields, usedAt: null, revokedAt: null });

    return Promise.resolve();
  }

  findByToken(token: string): Promise<RefreshTokenRecord | undefined> {
    const record = this.records.get(token);

    return Promise.resolve(record === undefined ? undefined : { ...record });
  }

  async rotate(currentId: string, next: NewRefreshToken, now: Date): Promise<boolean> {
    const current = [...this.records.values()].find((record) => record.id === currentId);

    if (current === undefined) {
      return false;
    }

    if (current.usedAt !== null || current.revokedAt !== null) {
      return false;
    }

    current.usedAt = now;
    await this.save(next);

    return true;
  }

  revokeFamily(familyId: string, now: Date): Promise<void> {
    for (const record of this.records.values()) {
      if (record.familyId === familyId && record.revokedAt === null) {
        record.revokedAt = now;
      }
    }

    return Promise.resolve();
  }
}
