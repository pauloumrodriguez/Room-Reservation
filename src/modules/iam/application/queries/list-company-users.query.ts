import type { Actor } from '../../../../shared/domain/actor';

export interface ListCompanyUsersData {
  actor: Actor;
  companyId: string;
  isActive?: boolean;
  search?: string;
  limit: number;
  afterId?: string;
}

export class ListCompanyUsersQuery {
  constructor(readonly data: ListCompanyUsersData) {}
}
