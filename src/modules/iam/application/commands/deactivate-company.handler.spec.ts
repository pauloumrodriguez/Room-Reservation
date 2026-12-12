import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { InMemoryCompanyRepository } from '../../infrastructure/in-memory-company.repository';
import { InMemoryRefreshTokenStore } from '../../infrastructure/in-memory-refresh-token.store';
import { InMemoryUserRepository } from '../../infrastructure/in-memory-user.repository';
import { DeactivateCompanyCommand } from './deactivate-company.command';
import { DeactivateCompanyHandler } from './deactivate-company.handler';
import {
  buildingAdmin,
  company,
  NOW,
  RecordingBookingsReleaser,
  user,
} from '../../testing/fixtures';
import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';

const EXPIRES_AT = new Date('2026-12-08T12:00:00Z');

async function setup() {
  const companies = new InMemoryCompanyRepository();
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenStore();
  const bookings = new RecordingBookingsReleaser();
  const unitOfWork = new RecordingUnitOfWork();

  await companies.add(company('acme', 'Acme'));
  await companies.add(company('beta', 'Beta'));
  await users.add(user('acme-admin', 'acme', 'COMPANY_ADMIN'), 'hash');
  await users.add(user('acme-ana', 'acme'), 'hash');
  await users.add(user('beta-eva', 'beta'), 'hash');

  for (const userId of ['acme-admin', 'acme-ana', 'beta-eva']) {
    await refreshTokens.save({
      id: `token-of-${userId}`,
      userId,
      familyId: `family-of-${userId}`,
      token: `rt_${userId}`,
      expiresAt: EXPIRES_AT,
    });
  }

  const handler = new DeactivateCompanyHandler(
    unitOfWork,
    companies,
    users,
    refreshTokens,
    bookings,
    { now: () => NOW },
  );

  return { companies, users, refreshTokens, bookings, unitOfWork, handler };
}

const command = (companyId = 'acme') =>
  new DeactivateCompanyCommand({ actor: buildingAdmin, companyId });

describe('DeactivateCompanyHandler', () => {
  it('deactivates the company inside one transaction of that company', async () => {
    const { companies, unitOfWork, handler } = await setup();

    await handler.execute(command());

    expect((await companies.findById('acme'))?.toState()).toMatchObject({
      isActive: false,
      deactivatedAt: NOW,
    });
    expect(unitOfWork.companies).toEqual(['acme']);
  });

  it('deactivates every user of the company and nobody else', async () => {
    const { users, handler } = await setup();

    await handler.execute(command());

    expect((await users.findById('acme', 'acme-admin'))?.isActive).toBe(false);
    expect((await users.findById('acme', 'acme-ana'))?.isActive).toBe(false);
    expect((await users.findById('beta', 'beta-eva'))?.isActive).toBe(true);
  });

  it('ends the sessions of the users of the company', async () => {
    const { refreshTokens, handler } = await setup();

    await handler.execute(command());

    expect(await refreshTokens.findByToken('rt_acme-admin')).toMatchObject({ revokedAt: NOW });
    expect(await refreshTokens.findByToken('rt_acme-ana')).toMatchObject({ revokedAt: NOW });
    expect(await refreshTokens.findByToken('rt_beta-eva')).toMatchObject({ revokedAt: null });
  });

  it('cancels the upcoming bookings of the company', async () => {
    const { bookings, handler } = await setup();

    await handler.execute(command());

    expect(bookings.calls).toEqual([`withdraw company acme at ${NOW.toISOString()}`]);
  });

  it('rejects a company that does not exist', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command('missing'))).rejects.toBeInstanceOf(CompanyNotFoundError);
  });

  it('changes nothing when the company is already deactivated', async () => {
    const { companies, bookings, handler } = await setup();
    await handler.execute(command());
    bookings.calls.length = 0;

    await handler.execute(command());

    expect(bookings.calls).toEqual([]);
    expect((await companies.findById('acme'))?.toState().deactivatedAt).toEqual(NOW);
  });
});
