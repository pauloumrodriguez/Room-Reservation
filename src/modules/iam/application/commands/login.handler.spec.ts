import { InvalidCredentialsError } from '../../domain/errors/invalid-credentials.error';
import { TooManyAttemptsError } from '../../domain/errors/too-many-attempts.error';
import { Argon2PasswordHasher } from '../../infrastructure/argon2-password-hasher';
import { InMemoryLoginAttemptLimiter } from '../../infrastructure/in-memory-login-attempt-limiter';
import { InMemoryRefreshTokenStore } from '../../infrastructure/in-memory-refresh-token.store';
import type { AccessTokenClaims, AccessTokenIssuer } from '../ports/access-token-issuer';
import type { AuthUserReader, AuthUserWithPassword } from '../ports/auth-user-reader';
import { REFRESH_TOKEN_LIFETIME_IN_MILLIS, SessionTokens } from '../session-tokens';
import { LoginCommand, type LoginData } from './login.command';
import { LoginHandler } from './login.handler';

const NOW = new Date('2026-12-01T12:00:00Z');
const PASSWORD = 'correct horse battery staple';
// The cheapest Argon2id cost, to keep the tests fast. Production uses the OWASP cost.
const hasher = new Argon2PasswordHasher({ memory: 8, passes: 1, parallelism: 1 });

const accessTokens: AccessTokenIssuer = {
  lifetimeInSeconds: 900,
  issue: (claims: AccessTokenClaims) =>
    Promise.resolve(`access:${claims.userId}:${claims.role}:${claims.companyId ?? 'none'}`),
};

let idCount = 0;
let tokenCount = 0;

async function setup(changes: Partial<AuthUserWithPassword> = {}) {
  const ana: AuthUserWithPassword = {
    id: 'user-ana',
    companyId: 'company-acme',
    role: 'EMPLOYEE',
    isActive: true,
    passwordHash: await hasher.hash(PASSWORD),
    ...changes,
  };
  const users: AuthUserReader = {
    findByEmail: (email) => Promise.resolve(email === 'ana@acme.com' ? ana : undefined),
    findById: () => Promise.reject(new Error('login looks users up by email')),
  };
  const limiter = new InMemoryLoginAttemptLimiter();
  const store = new InMemoryRefreshTokenStore();
  const sessionTokens = new SessionTokens(
    { generate: () => `id-${String((idCount += 1))}` },
    { generate: () => `rt_${String((tokenCount += 1))}` },
    accessTokens,
  );
  const work = { hash: jest.spyOn(hasher, 'hash'), verify: jest.spyOn(hasher, 'verify') };
  const handler = new LoginHandler(users, hasher, limiter, store, sessionTokens, {
    now: () => NOW,
  });

  return { handler, store, work };
}

function command(changes: Partial<LoginData> = {}): LoginCommand {
  return new LoginCommand({
    email: 'ana@acme.com',
    password: PASSWORD,
    ip: '203.0.113.7',
    ...changes,
  });
}

async function failTimes(handler: LoginHandler, times: number): Promise<void> {
  for (let count = 0; count < times; count += 1) {
    await expect(handler.execute(command({ password: 'wrong' }))).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
  }
}

describe('LoginHandler', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('hands back an access token and a refresh token for the right password', async () => {
    const { handler } = await setup();

    const tokens = await handler.execute(command());

    expect(tokens).toEqual({
      accessToken: 'access:user-ana:EMPLOYEE:company-acme',
      expiresIn: 900,
      refreshToken: expect.stringMatching(/^rt_/) as string,
    });
  });

  it('keeps the refresh token for 7 days, in a family of its own', async () => {
    const { handler, store } = await setup();

    const first = await handler.execute(command());
    const second = await handler.execute(command());

    const firstRecord = await store.findByToken(first.refreshToken);
    const secondRecord = await store.findByToken(second.refreshToken);
    expect(firstRecord).toMatchObject({
      userId: 'user-ana',
      expiresAt: new Date(NOW.getTime() + REFRESH_TOKEN_LIFETIME_IN_MILLIS),
      usedAt: null,
      revokedAt: null,
    });
    expect(secondRecord?.familyId).not.toBe(firstRecord?.familyId);
  });

  it('finds the email whatever its case and surrounding spaces', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command({ email: '  Ana@ACME.com ' }))).resolves.toHaveProperty(
      'accessToken',
    );
  });

  it('refuses a wrong password', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command({ password: 'wrong' }))).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
  });

  it('refuses an unknown email after the same password work, so timing does not reveal it', async () => {
    const { handler, work } = await setup();

    await expect(handler.execute(command({ email: 'nobody@acme.com' }))).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(work.hash.mock.calls.length + work.verify.mock.calls.length).toBe(1);
  });

  it('refuses an inactive user, or one of an inactive company, even with the right password', async () => {
    const { handler } = await setup({ isActive: false });

    await expect(handler.execute(command())).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('blocks the email after 5 failures, before checking any password', async () => {
    const { handler, work } = await setup();
    await failTimes(handler, 5);
    work.verify.mockClear();

    const attempt = handler.execute(command());

    await expect(attempt).rejects.toBeInstanceOf(TooManyAttemptsError);
    await expect(attempt).rejects.toHaveProperty('retryAfterSeconds', 15 * 60);
    expect(work.verify).not.toHaveBeenCalled();
  });

  it('counts the failures of an email whatever its case', async () => {
    const { handler } = await setup();
    await failTimes(handler, 4);
    await expect(
      handler.execute(command({ email: 'ANA@acme.com', password: 'wrong' })),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    await expect(handler.execute(command())).rejects.toBeInstanceOf(TooManyAttemptsError);
  });

  it('forgets the failures of the email after a successful login', async () => {
    const { handler } = await setup();
    await failTimes(handler, 4);
    await handler.execute(command());
    await failTimes(handler, 4);

    await expect(handler.execute(command())).resolves.toHaveProperty('accessToken');
  });

  it('lets only 5 of many attempts sent at once reach the password of an email', async () => {
    const { handler, work } = await setup();

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => handler.execute(command({ password: 'wrong' }))),
    );

    const refusals = results.map((result) =>
      result.status === 'rejected' ? (result.reason as Error).name : 'accepted',
    );
    expect(refusals.toSorted()).toEqual([
      ...Array<string>(5).fill('InvalidCredentialsError'),
      ...Array<string>(3).fill('TooManyAttemptsError'),
    ]);
    expect(work.verify).toHaveBeenCalledTimes(5);
  });

  it('counts the failures of an inactive user too', async () => {
    const { handler } = await setup({ isActive: false });
    await failTimes(handler, 5);

    await expect(handler.execute(command())).rejects.toBeInstanceOf(TooManyAttemptsError);
  });
});
