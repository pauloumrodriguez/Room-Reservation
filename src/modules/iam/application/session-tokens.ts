import type { IdGenerator } from '../../../shared/application/id-generator';
import type { AccessTokenIssuer } from './ports/access-token-issuer';
import type { AuthUser } from './ports/auth-user-reader';
import type { RefreshTokenGenerator } from './ports/refresh-token-generator';
import type { NewRefreshToken } from './ports/refresh-token-store';

export const REFRESH_TOKEN_LIFETIME_IN_MILLIS = 7 * 24 * 60 * 60_000;

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

// Builds what a login or a refresh hands back: a short-lived access token and a
// refresh token that lasts 7 days and belongs to the family of its login.
export class SessionTokens {
  constructor(
    private readonly ids: IdGenerator,
    private readonly refreshTokens: RefreshTokenGenerator,
    private readonly accessTokens: AccessTokenIssuer,
  ) {}

  startFamily(userId: string, now: Date): NewRefreshToken {
    return this.refreshToken(userId, this.ids.generate(), now);
  }

  continueFamily(current: { userId: string; familyId: string }, now: Date): NewRefreshToken {
    return this.refreshToken(current.userId, current.familyId, now);
  }

  async issue(user: AuthUser, refreshToken: NewRefreshToken): Promise<IssuedTokens> {
    const accessToken = await this.accessTokens.issue({
      userId: user.id,
      companyId: user.companyId,
      role: user.role,
    });

    return {
      accessToken,
      expiresIn: this.accessTokens.lifetimeInSeconds,
      refreshToken: refreshToken.token,
    };
  }

  private refreshToken(userId: string, familyId: string, now: Date): NewRefreshToken {
    return {
      id: this.ids.generate(),
      userId,
      familyId,
      token: this.refreshTokens.generate(),
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_LIFETIME_IN_MILLIS),
    };
  }
}
