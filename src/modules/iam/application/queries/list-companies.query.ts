export interface ListCompaniesData {
  isActive?: boolean;
  limit: number;
  afterId?: string;
}

export class ListCompaniesQuery {
  constructor(readonly data: ListCompaniesData) {}
}
