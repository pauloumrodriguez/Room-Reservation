import type { Actor } from '../../../../shared/domain/actor';
import { CannotDeactivateSelfError } from '../../domain/errors/cannot-deactivate-self.error';
import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { ForbiddenActionError } from '../../domain/errors/forbidden-action.error';
import { UserNotFoundError } from '../../domain/errors/user-not-found.error';
import { InMemoryRefreshTokenStore } from '../../infrastructure/in-memory-refresh-token.store';
import { InMemoryUserRepository } from '../../infrastructure/in-memory-user.repository';
import { DeactivateUserCommand } from './deactivate-user.command';
import { DeactivateUserHandler } from './deactivate-user.handler';
import {
  acmeAdmin,
  buildingAdmin,
  NOW,
  RecordingBookingsReleaser,
  user,
} from '../../testing/fixtures';
import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';

async function setup() {
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenStore();
  const bookings = new RecordingBookingsReleaser();
  const unitOfWork = new RecordingUnitOfWork();

  await users.add(user('acme-admin', 'acme', 'COMPANY_ADMIN'), 'hash');
  await users.add(user('acme-other-admin', 'acme', 'COMPANY_ADMIN'), 'hash');
  await users.add(user('acme-ana', 'acme'), 'hash');
  await users.add(user('beta-eva', 'beta'), 'hash');
  await refreshTokens.save({
    id: 'token-1',
    userId: 'acme-ana',
    familyId: 'family-1',
    token: 'rt_acme-ana',
    expiresAt: new Date('2026-12-08T12:00:00Z'),
  });

  const handler = new DeactivateUserHandler(unitOfWork, users, refreshTokens, bookings, {
    now: () => NOW,
  });

  return { users, refreshTokens, bookings, unitOfWork, handler };
}

const command = (actor: Actor, userId = 'acme-ana', companyId = 'acme') =>
  new DeactivateUserCommand({ actor, companyId, userId });

describe('DeactivateUserHandler', () => {
  it('deactivates the user inside one transaction of the company', async () => {
    const { users, unitOfWork, handler } = await setup();

    await handler.execute(command(acmeAdmin));

    expect((await users.findById('acme', 'acme-ana'))?.toState()).toMatchObject({
      isActive: false,
      deactivatedAt: NOW,
    });
    expect(unitOfWork.companies).toEqual(['acme']);
  });

  it('ends the sessions of the user', async () => {
    const { refreshTokens, handler } = await setup();

    await handler.execute(command(acmeAdmin));

    expect(await refreshTokens.findByToken('rt_acme-ana')).toMatchObject({ revokedAt: NOW });
  });

  it('releases the upcoming bookings of the user', async () => {
    const { bookings, handler } = await setup();

    await handler.execute(command(acmeAdmin));

    expect(bookings.calls).toEqual([`release user acme-ana at ${NOW.toISOString()}`]);
  });

  it('lets the building admin deactivate a company admin', async () => {
    const { users, handler } = await setup();

    await handler.execute(command(buildingAdmin, 'acme-admin'));

    expect((await users.findById('acme', 'acme-admin'))?.isActive).toBe(false);
  });

  it('passes on the rules of who manages whom and changes nothing', async () => {
    const { users, bookings, handler } = await setup();

    await expect(handler.execute(command(acmeAdmin, 'acme-other-admin'))).rejects.toBeInstanceOf(
      ForbiddenActionError,
    );
    expect((await users.findById('acme', 'acme-other-admin'))?.isActive).toBe(true);
    expect(bookings.calls).toEqual([]);
  });

  it('does not let the actor deactivate themselves', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command(acmeAdmin, 'acme-admin'))).rejects.toBeInstanceOf(
      CannotDeactivateSelfError,
    );
  });

  it('rejects a user that is not in the company of the route', async () => {
    const { handler } = await setup();

    await expect(
      handler.execute(command(buildingAdmin, 'beta-eva', 'acme')),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it('answers a company admin as if another company did not exist', async () => {
    const { unitOfWork, handler } = await setup();

    await expect(handler.execute(command(acmeAdmin, 'beta-eva', 'beta'))).rejects.toBeInstanceOf(
      CompanyNotFoundError,
    );
    expect(unitOfWork.companies).toEqual([]);
  });

  it('changes nothing when the user is already deactivated', async () => {
    const { bookings, handler } = await setup();
    await handler.execute(command(acmeAdmin));
    bookings.calls.length = 0;

    await handler.execute(command(acmeAdmin));

    expect(bookings.calls).toEqual([]);
  });
});
