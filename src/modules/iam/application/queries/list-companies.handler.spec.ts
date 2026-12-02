import type { Page, PageRequest } from '../../../../shared/application/pagination';
import type { CompanyFilter, CompanyReader, CompanyView } from '../ports/company-reader';
import { ListCompaniesHandler } from './list-companies.handler';
import { ListCompaniesQuery } from './list-companies.query';

const ACME: CompanyView = {
  id: 'acme',
  name: 'Acme',
  isActive: true,
  createdAt: new Date('2026-11-30T12:00:00Z'),
};

class SpyCompanyReader implements CompanyReader {
  readonly lists: { filter: CompanyFilter; page: PageRequest }[] = [];

  findById(): Promise<CompanyView | undefined> {
    return Promise.resolve(undefined);
  }

  list(filter: CompanyFilter, page: PageRequest): Promise<Page<CompanyView>> {
    this.lists.push({ filter, page });

    return Promise.resolve({ items: [ACME], nextAfterId: 'acme' });
  }
}

describe('ListCompaniesHandler', () => {
  it('reads one page of companies with the filter it was given', async () => {
    const reader = new SpyCompanyReader();
    const handler = new ListCompaniesHandler(reader);

    const page = await handler.execute(
      new ListCompaniesQuery({ isActive: false, limit: 20, afterId: 'zeta' }),
    );

    expect(page).toEqual({ items: [ACME], nextAfterId: 'acme' });
    expect(reader.lists).toEqual([
      { filter: { isActive: false }, page: { limit: 20, afterId: 'zeta' } },
    ]);
  });
});
