import type { Page, PageRequest } from '../../../shared/application/pagination';
import { afterIdCondition, toPage } from '../../../shared/infrastructure/database/page';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type {
  CompanyFilter,
  CompanyReader,
  CompanyView,
} from '../application/ports/company-reader';

const COMPANY_VIEW = { id: true, name: true, isActive: true, createdAt: true } as const;

export class PrismaCompanyReader implements CompanyReader {
  constructor(private readonly database: TenantDatabase) {}

  async findById(companyId: string): Promise<CompanyView | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.company.findUnique({ where: { id: companyId }, select: COMPANY_VIEW }),
    );

    return row ?? undefined;
  }

  async list(filter: CompanyFilter, page: PageRequest): Promise<Page<CompanyView>> {
    const rows = await this.database.transaction((tx) =>
      tx.company.findMany({
        where: { ...filter, ...afterIdCondition(page.afterId) },
        select: COMPANY_VIEW,
        orderBy: { id: 'asc' },
        take: page.limit + 1,
      }),
    );

    return toPage(rows, page.limit);
  }
}
