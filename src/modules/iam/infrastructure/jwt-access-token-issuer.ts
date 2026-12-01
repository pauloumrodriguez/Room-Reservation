import type { JwtService } from '@nestjs/jwt';

import type { UserRole } from '../../../shared/domain/user-role';
import type {
  AccessTokenClaims,
  AccessTokenIssuer,
} from '../application/ports/access-token-issuer';

export const ACCESS_TOKEN_LIFETIME_IN_SECONDS = 15 * 60;

// The claims of docs/03: sub is the user id, companyId is null for the BUILDING_ADMIN.
export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  companyId: string | null;
}

// The JwtService carries the secret and the algorithm (HS256, the default).
export class JwtAccessTokenIssuer implements AccessTokenIssuer {
  readonly lifetimeInSeconds = ACCESS_TOKEN_LIFETIME_IN_SECONDS;

  constructor(private readonly jwt: JwtService) {}

  issue(claims: AccessTokenClaims): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: claims.userId,
      role: claims.role,
      companyId: claims.companyId,
    };

    return this.jwt.signAsync(payload, { expiresIn: this.lifetimeInSeconds });
  }
}
