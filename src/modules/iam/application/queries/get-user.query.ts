import type { Actor } from '../../../../shared/domain/actor';

export interface GetUserData {
  actor: Actor;
  companyId: string;
  userId: string;
}

export class GetUserQuery {
  constructor(readonly data: GetUserData) {}
}
