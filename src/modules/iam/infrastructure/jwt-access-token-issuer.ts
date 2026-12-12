import type { JwtService } from '@nestjs/jwt';

import type { UserRole } from '../../../shared/domain/user-role';
import type {
  AccessTokenClaims,
  AccessTokenIssuer,
} from '../application/ports/access-token-issuer';

export const ACCESS_TOKEN_LIFETIME_IN_SECONDS = 15 * 60;

// Who signs the access tokens (iss) and who they are for (aud): this API, both times.
// A token signed with the same secret for anything else is not an access token.
export const ACCESS_TOKEN_ISSUER = 'room-reservation-api';
export const ACCESS_TOKEN_AUDIENCE = 'room-reservation-api';

// The claims of docs/03 about the caller: sub is the user id, companyId is null for
// the BUILDING_ADMIN. The token also carries iss, aud, iat and exp.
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

    return this.jwt.signAsync(payload, {
      expiresIn: this.lifetimeInSeconds,
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    });
  }
}
