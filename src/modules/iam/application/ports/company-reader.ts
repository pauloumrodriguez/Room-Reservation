import type { Page, PageRequest } from '../../../../shared/application/pagination';

export interface CompanyView {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: Date;
}

export interface CompanyFilter {
  isActive?: boolean;
}

// The read side of companies: answers in the shape of the API, with no aggregate.
export interface CompanyReader {
  findById(companyId: string): Promise<CompanyView | undefined>;
  list(filter: CompanyFilter, page: PageRequest): Promise<Page<CompanyView>>;
}
