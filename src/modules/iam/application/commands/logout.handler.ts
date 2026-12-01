import type { Clock } from '../../../../shared/application/clock';
import type { RefreshTokenStore } from '../ports/refresh-token-store';
import type { LogoutCommand } from './logout.command';

// Ends one session: the refresh tokens of that login stop working. The access token
// still lives until it expires, 15 minutes at most. An unknown token, or one of
// another user, changes nothing and is not an error: logout always succeeds.
export class LogoutHandler {
  constructor(
    private readonly refreshTokens: RefreshTokenStore,
    private readonly clock: Clock,
  ) {}

  async execute(command: LogoutCommand): Promise<void> {
    const { userId, refreshToken } = command.data;
    const token = await this.refreshTokens.findByToken(refreshToken);

    if (token?.userId === userId) {
      await this.refreshTokens.revokeFamily(token.familyId, this.clock.now());
    }
  }
}
