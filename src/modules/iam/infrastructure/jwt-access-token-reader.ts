import type { JwtService } from '@nestjs/jwt';

import { isUserRole } from '../../../shared/domain/user-role';
import type { AuthenticatedUser } from '../../../shared/infrastructure/http/authenticated-user';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  type AccessTokenPayload,
} from './jwt-access-token-issuer';

// Who an Authorization header proves is calling, or nobody: a header that is missing
// or not Bearer and a token that is malformed, forged, expired, or signed by or for
// anything but this API all prove nothing.
export async function readAccessToken(
  jwt: JwtService,
  authorization: string | undefined,
): Promise<AuthenticatedUser | undefined> {
  const [scheme, token] = authorization?.split(' ') ?? [];

  if (scheme?.toLowerCase() !== 'bearer' || token === undefined || token === '') {
    return undefined;
  }

  const payload = await jwt
    .verifyAsync<object>(token, { issuer: ACCESS_TOKEN_ISSUER, audience: ACCESS_TOKEN_AUDIENCE })
    .catch(() => undefined);

  if (payload === undefined || !isAccessTokenPayload(payload)) {
    return undefined;
  }

  return { id: payload.sub, companyId: payload.companyId, role: payload.role };
}

// A valid signature only proves the token came from this API. The claims are still
// checked, as they will decide what RLS lets the request see. So is the expiry: the
// library takes a token without one as a token that never expires.
function isAccessTokenPayload(payload: object): payload is AccessTokenPayload {
  const { sub, role, companyId, exp } = payload as Partial<
    Record<keyof AccessTokenPayload | 'exp', unknown>
  >;

  if (typeof exp !== 'number' || typeof sub !== 'string' || !isUserRole(role)) {
    return false;
  }

  return role === 'BUILDING_ADMIN' ? companyId === null : typeof companyId === 'string';
}
