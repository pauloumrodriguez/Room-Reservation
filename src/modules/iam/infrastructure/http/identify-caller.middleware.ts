import type { ServerResponse } from 'node:http';

import type { JwtService } from '@nestjs/jwt';

import type { AuthenticatedRequest } from '../../../../shared/infrastructure/http/authenticated-user';
import { readAccessToken } from '../jwt-access-token-reader';

// Reads the access token once, before anything needs to know who is calling: the
// request limit counts by the caller, the guard demands one and the log names them.
// A request with no token, or with one that proves nothing, just goes on with nobody.
export function identifyCaller(jwt: JwtService) {
  return async (
    request: AuthenticatedRequest,
    _response: ServerResponse,
    next: () => void,
  ): Promise<void> => {
    const caller = await readAccessToken(jwt, request.headers.authorization);

    if (caller !== undefined) {
      request.caller = caller;
    }

    next();
  };
}
