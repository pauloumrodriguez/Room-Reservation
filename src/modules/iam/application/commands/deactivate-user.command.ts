import type { Actor } from '../../../../shared/domain/actor';

export interface DeactivateUserData {
  actor: Actor;
  companyId: string;
  userId: string;
}

export class DeactivateUserCommand {
  constructor(readonly data: DeactivateUserData) {}
}
