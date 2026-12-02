import type { Page } from '../../../../shared/application/pagination';
import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { assertCanReachCompany } from '../company-reach';
import type { CompanyReader } from '../ports/company-reader';
import type { UserFilter, UserReader, UserSummary, UserView } from '../ports/user-reader';
import type { ListCompanyUsersQuery } from './list-company-users.query';

export class ListCompanyUsersHandler {
  constructor(
    private readonly companies: CompanyReader,
    private readonly users: UserReader,
  ) {}

  async execute(query: ListCompanyUsersQuery): Promise<Page<UserView> | Page<UserSummary>> {
    const { actor, companyId, isActive, search, limit, afterId } = query.data;

    assertCanReachCompany(actor, companyId);

    if ((await this.companies.findById(companyId)) === undefined) {
      throw new CompanyNotFoundError();
    }

    const page = afterId === undefined ? { limit } : { limit, afterId };

    // An employee lists coworkers to invite them: only active ones, only the summary.
    if (actor.role === 'EMPLOYEE') {
      const { items, nextAfterId } = await this.users.list(
        companyId,
        withSearch({ isActive: true }, search),
        page,
      );

      return { items: items.map(({ id, name, email }) => ({ id, name, email })), nextAfterId };
    }

    const filter = isActive === undefined ? {} : { isActive };

    return await this.users.list(companyId, withSearch(filter, search), page);
  }
}

function withSearch(filter: UserFilter, search: string | undefined): UserFilter {
  return search === undefined ? filter : { ...filter, search };
}
