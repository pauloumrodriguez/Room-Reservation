import type { Page, PageRequest } from '../../../shared/application/pagination';
import type { UserRole } from '../../../shared/domain/user-role';
import { escapeLike } from '../../../shared/infrastructure/database/like-pattern';
import { afterIdCondition, toPage } from '../../../shared/infrastructure/database/page';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { UserFilter, UserReader, UserView } from '../application/ports/user-reader';
import { companyUserFields } from './company-user-row';

const USER_VIEW = {
  id: true,
  name: true,
  email: true,
  role: true,
  companyId: true,
  isActive: true,
} as const;

interface UserViewRow extends Omit<UserView, 'companyId' | 'role'> {
  companyId: string | null;
  role: UserRole;
}

export class PrismaUserReader implements UserReader {
  constructor(private readonly database: TenantDatabase) {}

  async findById(companyId: string, userId: string): Promise<UserView | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.user.findFirst({ where: { id: userId, companyId }, select: USER_VIEW }),
    );

    return row === null ? undefined : toView(row);
  }

  async list(companyId: string, filter: UserFilter, page: PageRequest): Promise<Page<UserView>> {
    const rows = await this.database.transaction((tx) =>
      tx.user.findMany({
        where: {
          companyId,
          ...(filter.isActive === undefined ? {} : { isActive: filter.isActive }),
          ...searchCondition(filter.search),
          ...afterIdCondition(page.afterId),
        },
        select: USER_VIEW,
        orderBy: { id: 'asc' },
        take: page.limit + 1,
      }),
    );

    return toPage(rows.map(toView), page.limit);
  }
}

function searchCondition(search: string | undefined) {
  if (search === undefined) {
    return {};
  }

  const contains = { contains: escapeLike(search), mode: 'insensitive' as const };

  return { OR: [{ name: contains }, { email: contains }] };
}

function toView(row: UserViewRow): UserView {
  return { ...row, ...companyUserFields(row) };
}
