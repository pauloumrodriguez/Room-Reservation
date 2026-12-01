import { InvalidRefreshTokenError } from '../../domain/errors/invalid-refresh-token.error';
import { InMemoryRefreshTokenStore } from '../../infrastructure/in-memory-refresh-token.store';
import type { AccessTokenClaims, AccessTokenIssuer } from '../ports/access-token-issuer';
import type { AuthUser, AuthUserReader } from '../ports/auth-user-reader';
import { REFRESH_TOKEN_LIFETIME_IN_MILLIS, SessionTokens } from '../session-tokens';
import { RefreshSessionCommand } from './refresh-session.command';
import { RefreshSessionHandler } from './refresh-session.handler';

const LOGGED_IN_AT = new Date('2026-12-01T12:00:00Z');
const NOW = new Date('2026-12-02T09:00:00Z');

const accessTokens: AccessTokenIssuer = {
  lifetimeInSeconds: 900,
  issue: (claims: AccessTokenClaims) =>
    Promise.resolve(`access:${claims.userId}:${claims.role}:${claims.companyId ?? 'none'}`),
};

let idCount = 0;
let tokenCount = 0;

async function setup(changes: Partial<AuthUser> = {}, now: Date = NOW) {
  const ana: AuthUser = {
    id: 'user-ana',
    companyId: 'company-acme',
    role: 'EMPLOYEE',
    isActive: true,
    ...changes,
  };
  const users: AuthUserReader = {
    findByEmail: () => Promise.reject(new Error('refresh looks users up by id')),
    findById: (userId) => Promise.resolve(userId === ana.id ? ana : undefined),
  };
  const store = new InMemoryRefreshTokenStore();
  const sessionTokens = new SessionTokens(
    { generate: () => `id-${String((idCount += 1))}` },
    { generate: () => `rt_${String((tokenCount += 1))}` },
    accessTokens,
  );
  const handler = new RefreshSessionHandler(users, store, sessionTokens, { now: () => now });

  // What a login at LOGGED_IN_AT left behind.
  const loginToken = sessionTokens.startFamily(ana.id, LOGGED_IN_AT);
  await store.save(loginToken);

  return { handler, store, loginToken: loginToken.token, familyId: loginToken.familyId };
}

const refresh = (handler: RefreshSessionHandler, refreshToken: string) =>
  handler.execute(new RefreshSessionCommand({ refreshToken }));

describe('RefreshSessionHandler', () => {
  it('hands back a new pair for a valid refresh token', async () => {
    const { handler, loginToken } = await setup();

    const tokens = await refresh(handler, loginToken);

    expect(tokens).toEqual({
      accessToken: 'access:user-ana:EMPLOYEE:company-acme',
      expiresIn: 900,
      refreshToken: expect.stringMatching(/^rt_/) as string,
    });
    expect(tokens.refreshToken).not.toBe(loginToken);
  });

  it('marks the old token as used and keeps the new one in the same family for 7 days', async () => {
    const { handler, store, loginToken, familyId } = await setup();

    const tokens = await refresh(handler, loginToken);

    await expect(store.findByToken(loginToken)).resolves.toMatchObject({ usedAt: NOW });
    await expect(store.findByToken(tokens.refreshToken)).resolves.toMatchObject({
      familyId,
      expiresAt: new Date(NOW.getTime() + REFRESH_TOKEN_LIFETIME_IN_MILLIS),
      usedAt: null,
    });
  });

  it('puts the current role and company of the user in the new access token', async () => {
    const { handler, loginToken } = await setup({ role: 'COMPANY_ADMIN' });

    const tokens = await refresh(handler, loginToken);

    expect(tokens.accessToken).toBe('access:user-ana:COMPANY_ADMIN:company-acme');
  });

  it('lets each new token be used in turn', async () => {
    const { handler, loginToken } = await setup();

    const second = await refresh(handler, loginToken);
    const third = await refresh(handler, second.refreshToken);

    expect(third.refreshToken).not.toBe(second.refreshToken);
  });

  it('refuses a token it never issued', async () => {
    const { handler } = await setup();

    await expect(refresh(handler, 'rt_made-up')).rejects.toBeInstanceOf(InvalidRefreshTokenError);
  });

  it('refuses an expired token', async () => {
    const sevenDaysLater = new Date(LOGGED_IN_AT.getTime() + REFRESH_TOKEN_LIFETIME_IN_MILLIS);
    const { handler, loginToken } = await setup({}, sevenDaysLater);

    await expect(refresh(handler, loginToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
  });

  it('revokes the whole family when a used token shows up again', async () => {
    const { handler, store, loginToken } = await setup();
    const tokens = await refresh(handler, loginToken);
    const rotate = jest.spyOn(store, 'rotate');

    await expect(refresh(handler, loginToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    expect(rotate).not.toHaveBeenCalled();

    // The thief and the owner both lose the session: the newest token is dead too.
    await expect(refresh(handler, tokens.refreshToken)).rejects.toBeInstanceOf(
      InvalidRefreshTokenError,
    );
  });

  it('refuses a revoked token', async () => {
    const { handler, store, loginToken, familyId } = await setup();
    await store.revokeFamily(familyId, LOGGED_IN_AT);
    const rotate = jest.spyOn(store, 'rotate');

    await expect(refresh(handler, loginToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    expect(rotate).not.toHaveBeenCalled();
  });

  it('ends the session of a user who was deactivated', async () => {
    const { handler, store, loginToken } = await setup({ isActive: false });

    await expect(refresh(handler, loginToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    await expect(store.findByToken(loginToken)).resolves.toMatchObject({ revokedAt: NOW });
  });

  it('revokes the family when another request rotated the same token first', async () => {
    const { handler, store, loginToken } = await setup();
    jest.spyOn(store, 'rotate').mockResolvedValueOnce(false);

    await expect(refresh(handler, loginToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    await expect(store.findByToken(loginToken)).resolves.toMatchObject({ revokedAt: NOW });
  });
});
