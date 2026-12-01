import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { UserNotFoundError } from '../../domain/errors/user-not-found.error';
import { acmeAdmin, buildingAdmin } from '../../testing/fixtures';
import type { UserReader, UserView } from '../ports/user-reader';
import { GetUserHandler } from './get-user.handler';
import { GetUserQuery } from './get-user.query';

const BRUNO: UserView = {
  id: 'acme-bruno',
  name: 'Bruno Lima',
  email: 'bruno@acme.com',
  role: 'EMPLOYEE',
  companyId: 'acme',
  isActive: true,
};

const reader: UserReader = {
  findById: (companyId, userId) =>
    Promise.resolve(companyId === BRUNO.companyId && userId === BRUNO.id ? BRUNO : undefined),
  list: () => Promise.reject(new Error('not used')),
};

describe('GetUserHandler', () => {
  const handler = new GetUserHandler(reader);

  it('shows a user of the company', async () => {
    await expect(
      handler.execute(
        new GetUserQuery({ actor: acmeAdmin, companyId: 'acme', userId: 'acme-bruno' }),
      ),
    ).resolves.toEqual(BRUNO);
  });

  it('rejects a user that is not in that company', async () => {
    await expect(
      handler.execute(
        new GetUserQuery({ actor: buildingAdmin, companyId: 'beta', userId: 'acme-bruno' }),
      ),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it('answers a company admin as if another company did not exist', async () => {
    await expect(
      handler.execute(
        new GetUserQuery({ actor: acmeAdmin, companyId: 'beta', userId: 'beta-eva' }),
      ),
    ).rejects.toBeInstanceOf(CompanyNotFoundError);
  });
});
