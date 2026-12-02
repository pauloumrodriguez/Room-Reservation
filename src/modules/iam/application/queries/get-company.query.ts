import type { Actor } from '../../../../shared/domain/actor';

export interface GetCompanyData {
  actor: Actor;
  companyId: string;
}

export class GetCompanyQuery {
  constructor(readonly data: GetCompanyData) {}
}
