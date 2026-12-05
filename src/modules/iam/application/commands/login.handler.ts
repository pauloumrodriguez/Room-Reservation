import type { Clock } from '../../../../shared/application/clock';
import { InvalidCredentialsError } from '../../domain/errors/invalid-credentials.error';
import { TooManyAttemptsError } from '../../domain/errors/too-many-attempts.error';
import type { AuthUserReader, AuthUserWithPassword } from '../ports/auth-user-reader';
import type { LoginAttemptLimiter } from '../ports/login-attempt-limiter';
import type { PasswordHasher } from '../ports/password-hasher';
import type { RefreshTokenStore } from '../ports/refresh-token-store';
import type { IssuedTokens, SessionTokens } from '../session-tokens';
import type { LoginCommand } from './login.command';

export class LoginHandler {
  constructor(
    private readonly users: AuthUserReader,
    private readonly passwords: PasswordHasher,
    private readonly limiter: LoginAttemptLimiter,
    private readonly refreshTokens: RefreshTokenStore,
    private readonly sessionTokens: SessionTokens,
    private readonly clock: Clock,
  ) {}

  async execute(command: LoginCommand): Promise<IssuedTokens> {
    const { password, ip } = command.data;
    const attempt = { email: command.data.email.trim().toLowerCase(), ip };
    const now = this.clock.now();

    // The attempt counts from here on, before the slow password check: attempts sent
    // at once cannot all get through while the first ones are still verifying.
    const secondsToWait = await this.limiter.tryAcquire(attempt, now);

    if (secondsToWait > 0) {
      throw new TooManyAttemptsError(secondsToWait);
    }

    const user = await this.users.findByEmail(attempt.email);
    const passwordMatches = await this.checkPassword(password, user);

    // Nothing else to record: the attempt already counts as a failure.
    if (user === undefined || !passwordMatches || !user.isActive) {
      throw new InvalidCredentialsError();
    }

    await this.limiter.recordSuccess(attempt, now);

    const refreshToken = this.sessionTokens.startFamily(user.id, now);
    await this.refreshTokens.save(refreshToken);

    return this.sessionTokens.issue(user, refreshToken);
  }

  // An unknown email still costs one Argon2 run, the same as checking a password,
  // so the response time does not tell which emails exist.
  private async checkPassword(password: string, user?: AuthUserWithPassword): Promise<boolean> {
    if (user === undefined) {
      await this.passwords.hash(password);

      return false;
    }

    return this.passwords.verify(password, user.passwordHash);
  }
}
