import { InMemoryRefreshTokenStore } from '../../infrastructure/in-memory-refresh-token.store';
import { LogoutCommand } from './logout.command';
import { LogoutHandler } from './logout.handler';

const NOW = new Date('2026-12-01T18:00:00Z');
const EXPIRES_AT = new Date('2026-12-08T12:00:00Z');

async function setup() {
  const store = new InMemoryRefreshTokenStore();
  await store.save({
    id: 'rt-1',
    userId: 'user-ana',
    familyId: 'family-1',
    token: 'rt_old',
    expiresAt: EXPIRES_AT,
  });
  await store.save({
    id: 'rt-2',
    userId: 'user-ana',
    familyId: 'family-1',
    token: 'rt_new',
    expiresAt: EXPIRES_AT,
  });
  await store.save({
    id: 'rt-3',
    userId: 'user-ana',
    familyId: 'family-2',
    token: 'rt_phone',
    expiresAt: EXPIRES_AT,
  });
  const handler = new LogoutHandler(store, { now: () => NOW });

  return { handler, store };
}

const logout = (handler: LogoutHandler, userId: string, refreshToken: string) =>
  handler.execute(new LogoutCommand({ userId, refreshToken }));

describe('LogoutHandler', () => {
  it('revokes every token of the session the refresh token belongs to', async () => {
    const { handler, store } = await setup();

    await logout(handler, 'user-ana', 'rt_new');

    await expect(store.findByToken('rt_old')).resolves.toMatchObject({ revokedAt: NOW });
    await expect(store.findByToken('rt_new')).resolves.toMatchObject({ revokedAt: NOW });
  });

  it('keeps the other sessions of the user, such as another device', async () => {
    const { handler, store } = await setup();

    await logout(handler, 'user-ana', 'rt_new');

    await expect(store.findByToken('rt_phone')).resolves.toMatchObject({ revokedAt: null });
  });

  it('ignores a refresh token of another user', async () => {
    const { handler, store } = await setup();

    await logout(handler, 'user-bruno', 'rt_new');

    await expect(store.findByToken('rt_new')).resolves.toMatchObject({ revokedAt: null });
  });

  it('succeeds quietly for a token it does not know', async () => {
    const { handler } = await setup();

    await expect(logout(handler, 'user-ana', 'rt_made-up')).resolves.toBeUndefined();
  });
});
