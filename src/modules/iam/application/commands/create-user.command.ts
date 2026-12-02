import type { Actor } from '../../../../shared/domain/actor';
import type { CompanyUserRole } from '../../domain/user';

export interface CreateUserData {
  actor: Actor;
  companyId: string;
  name: string;
  email: string;
  password: string;
  role: CompanyUserRole;
}

export class CreateUserCommand {
  constructor(readonly data: CreateUserData) {}
}
