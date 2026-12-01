import type { Clock } from '../../../../shared/application/clock';
import { InvalidRefreshTokenError } from '../../domain/errors/invalid-refresh-token.error';
import type { AuthUserReader } from '../ports/auth-user-reader';
import type { RefreshTokenStore } from '../ports/refresh-token-store';
import type { IssuedTokens, SessionTokens } from '../session-tokens';
import type { RefreshSessionCommand } from './refresh-session.command';

// Rotation: every refresh token works once. If a used one comes back, someone holds
// a copy, so the whole session (the family) is revoked and both sides must log in.
export class RefreshSessionHandler {
  constructor(
    private readonly users: AuthUserReader,
    private readonly refreshTokens: RefreshTokenStore,
    private readonly sessionTokens: SessionTokens,
    private readonly clock: Clock,
  ) {}

  async execute(command: RefreshSessionCommand): Promise<IssuedTokens> {
    const now = this.clock.now();
    const current = await this.refreshTokens.findByToken(command.data.refreshToken);

    if (current === undefined) {
      throw new InvalidRefreshTokenError();
    }

    if (current.revokedAt !== null || current.expiresAt <= now) {
      throw new InvalidRefreshTokenError();
    }

    if (current.usedAt !== null) {
      return this.endSession(current.familyId, now);
    }

    const user = await this.users.findById(current.userId);

    // No user, or one deactivated (or of a deactivated company) since the login.
    if (!user?.isActive) {
      return this.endSession(current.familyId, now);
    }

    const next = this.sessionTokens.continueFamily(current, now);
    const rotated = await this.refreshTokens.rotate(current.id, next, now);

    if (!rotated) {
      return this.endSession(current.familyId, now);
    }

    return this.sessionTokens.issue(user, next);
  }

  private async endSession(familyId: string, now: Date): Promise<never> {
    await this.refreshTokens.revokeFamily(familyId, now);

    throw new InvalidRefreshTokenError();
  }
}
