import type { Actor } from '../../../../shared/domain/actor';

export interface DeactivateCompanyData {
  actor: Actor;
  companyId: string;
}

export class DeactivateCompanyCommand {
  constructor(readonly data: DeactivateCompanyData) {}
}
