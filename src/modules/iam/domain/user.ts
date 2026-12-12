import type { Actor } from '../../../shared/domain/actor';
import type { UserRole } from '../../../shared/domain/user-role';
import { CannotDeactivateSelfError } from './errors/cannot-deactivate-self.error';
import { ForbiddenActionError } from './errors/forbidden-action.error';
import { canManage } from './user-management';

// The roles a user of a company can have. The BUILDING_ADMIN belongs to no company.
export const COMPANY_USER_ROLES = [
  'COMPANY_ADMIN',
  'EMPLOYEE',
] as const satisfies readonly UserRole[];

export type CompanyUserRole = (typeof COMPANY_USER_ROLES)[number];

export interface CreateUserInput {
  id: string;
  companyId: string;
  name: string;
  email: string;
  role: CompanyUserRole;
  now: Date;
}

export interface UserState {
  id: string;
  companyId: string;
  name: string;
  email: string;
  role: CompanyUserRole;
  isActive: boolean;
  deactivatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// A user of a company. Like the company, a user is never deleted, only deactivated.
// The password is not part of it: the hash is stored when the user is added and only
// login ever reads it again.
export class User {
  private constructor(private readonly props: UserState) {}

  static create(input: CreateUserInput): User {
    return new User({
      id: input.id,
      companyId: input.companyId,
      name: input.name.trim(),
      // Login compares emails in lowercase, so they are stored that way too.
      email: input.email.trim().toLowerCase(),
      role: input.role,
      isActive: true,
      deactivatedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(state: UserState): User {
    return new User({ ...state });
  }

  toState(): UserState {
    return { ...this.props };
  }

  // Permission is checked even when there is nothing left to do, so an already
  // deactivated user does not answer differently to someone who is not allowed.
  deactivate(actor: Actor, now: Date): boolean {
    if (actor.id === this.props.id) {
      throw new CannotDeactivateSelfError();
    }

    if (!canManage(actor.role, this.props.role)) {
      throw new ForbiddenActionError();
    }

    if (!this.props.isActive) {
      return false;
    }

    this.props.isActive = false;
    this.props.deactivatedAt = now;
    this.props.updatedAt = now;

    return true;
  }

  get id(): string {
    return this.props.id;
  }

  get companyId(): string {
    return this.props.companyId;
  }

  get isActive(): boolean {
    return this.props.isActive;
  }
}
