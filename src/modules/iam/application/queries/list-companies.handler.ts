import type { Page } from '../../../../shared/application/pagination';
import type { CompanyReader, CompanyView } from '../ports/company-reader';
import type { ListCompaniesQuery } from './list-companies.query';

// Only the building admin lists companies; the roles guard sees to that.
export class ListCompaniesHandler {
  constructor(private readonly companies: CompanyReader) {}

  async execute(query: ListCompaniesQuery): Promise<Page<CompanyView>> {
    const { isActive, limit, afterId } = query.data;

    return await this.companies.list(
      isActive === undefined ? {} : { isActive },
      afterId === undefined ? { limit } : { limit, afterId },
    );
  }
}
