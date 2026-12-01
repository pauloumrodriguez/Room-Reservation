import type { Actor } from '../../../../shared/domain/actor';
import type { Page, PageRequest } from '../../../../shared/application/pagination';
import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { acmeAdmin, acmeEmployee, buildingAdmin } from '../../testing/fixtures';
import type { CompanyReader } from '../ports/company-reader';
import type { UserFilter, UserReader, UserView } from '../ports/user-reader';
import { ListCompanyUsersHandler } from './list-company-users.handler';
import { ListCompanyUsersQuery, type ListCompanyUsersData } from './list-company-users.query';

const BRUNO: UserView = {
  id: 'acme-bruno',
  name: 'Bruno Lima',
  email: 'bruno@acme.com',
  role: 'EMPLOYEE',
  companyId: 'acme',
  isActive: true,
};

const companies: CompanyReader = {
  findById: (companyId) =>
    Promise.resolve(
      ['acme', 'beta'].includes(companyId)
        ? { id: companyId, name: companyId, isActive: true, createdAt: new Date() }
        : undefined,
    ),
  list: () => Promise.reject(new Error('not used')),
};

class SpyUserReader implements UserReader {
  readonly lists: { companyId: string; filter: UserFilter; page: PageRequest }[] = [];

  findById(): Promise<UserView | undefined> {
    return Promise.resolve(undefined);
  }

  list(companyId: string, filter: UserFilter, page: PageRequest): Promise<Page<UserView>> {
    this.lists.push({ companyId, filter, page });

    return Promise.resolve({ items: [BRUNO], nextAfterId: null });
  }
}

function setup() {
  const users = new SpyUserReader();

  return { users, handler: new ListCompanyUsersHandler(companies, users) };
}

function query(actor: Actor, overrides: Partial<ListCompanyUsersData> = {}) {
  return new ListCompanyUsersQuery({ actor, companyId: 'acme', limit: 20, ...overrides });
}

describe('ListCompanyUsersHandler', () => {
  it('gives an admin the full view, with the filters it was given', async () => {
    const { users, handler } = setup();

    const page = await handler.execute(
      query(acmeAdmin, { isActive: false, search: 'bru', afterId: 'acme-ana' }),
    );

    expect(page).toEqual({ items: [BRUNO], nextAfterId: null });
    expect(users.lists).toEqual([
      {
        companyId: 'acme',
        filter: { isActive: false, search: 'bru' },
        page: { limit: 20, afterId: 'acme-ana' },
      },
    ]);
  });

  it('gives an employee only the active coworkers, with name and email', async () => {
    const { users, handler } = setup();

    const page = await handler.execute(query(acmeEmployee, { isActive: false }));

    expect(page.items).toEqual([{ id: 'acme-bruno', name: 'Bruno Lima', email: 'bruno@acme.com' }]);
    expect(users.lists[0]?.filter).toEqual({ isActive: true });
  });

  it('lets the building admin list the users of any company', async () => {
    const { users, handler } = setup();

    await handler.execute(query(buildingAdmin, { companyId: 'beta' }));

    expect(users.lists[0]?.companyId).toBe('beta');
  });

  it('rejects a company that does not exist', async () => {
    const { handler } = setup();

    await expect(
      handler.execute(query(buildingAdmin, { companyId: 'missing' })),
    ).rejects.toBeInstanceOf(CompanyNotFoundError);
  });

  it('answers an employee as if another company did not exist', async () => {
    const { users, handler } = setup();

    await expect(
      handler.execute(query(acmeEmployee, { companyId: 'beta' })),
    ).rejects.toBeInstanceOf(CompanyNotFoundError);
    expect(users.lists).toEqual([]);
  });
});
