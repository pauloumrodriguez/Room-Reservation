import { randomBytes } from 'node:crypto';

import type { RefreshTokenGenerator } from '../application/ports/refresh-token-generator';

// 256 random bits: nothing to guess. The rt_ prefix makes a leaked token easy to
// recognize in logs and secret scanners.
export class RandomRefreshTokenGenerator implements RefreshTokenGenerator {
  generate(): string {
    return `rt_${randomBytes(32).toString('base64url')}`;
  }
}
