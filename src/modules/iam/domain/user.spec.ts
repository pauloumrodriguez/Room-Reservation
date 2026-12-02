import type { Actor } from '../../../shared/domain/actor';
import { CannotDeactivateSelfError } from './errors/cannot-deactivate-self.error';
import { ForbiddenActionError } from './errors/forbidden-action.error';
import { type CreateUserInput, User } from './user';

const CREATED_AT = new Date('2026-11-30T12:00:00Z');
const NOW = new Date('2026-12-01T12:00:00Z');

const buildingAdmin: Actor = { id: 'building-admin', companyId: null, role: 'BUILDING_ADMIN' };
const companyAdmin: Actor = { id: 'admin-1', companyId: 'company-1', role: 'COMPANY_ADMIN' };

function newUser(overrides: Partial<CreateUserInput> = {}): User {
  return User.create({
    id: 'user-1',
    companyId: 'company-1',
    name: ' Bruno Lima ',
    email: '  Bruno@Acme.COM ',
    passwordHash: 'hash-of-the-password',
    role: 'EMPLOYEE',
    now: CREATED_AT,
    ...overrides,
  });
}

describe('User.create', () => {
  it('creates an active user with a trimmed name and a normalized email', () => {
    expect(newUser().toState()).toEqual({
      id: 'user-1',
      companyId: 'company-1',
      name: 'Bruno Lima',
      email: 'bruno@acme.com',
      passwordHash: 'hash-of-the-password',
      role: 'EMPLOYEE',
      isActive: true,
      deactivatedAt: null,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });
  });
});

describe('User.deactivate', () => {
  it('lets the building admin deactivate a company admin', () => {
    const user = newUser({ role: 'COMPANY_ADMIN' });

    expect(user.deactivate(buildingAdmin, NOW)).toBe(true);
    expect(user.toState()).toMatchObject({ isActive: false, deactivatedAt: NOW, updatedAt: NOW });
  });

  it('lets a company admin deactivate an employee', () => {
    const user = newUser();

    expect(user.deactivate(companyAdmin, NOW)).toBe(true);
    expect(user.isActive).toBe(false);
  });

  it('does not let a company admin deactivate another company admin', () => {
    const user = newUser({ role: 'COMPANY_ADMIN' });

    expect(() => user.deactivate(companyAdmin, NOW)).toThrow(ForbiddenActionError);
    expect(user.isActive).toBe(true);
  });

  it('does not let an employee deactivate anyone', () => {
    const employee: Actor = { id: 'user-2', companyId: 'company-1', role: 'EMPLOYEE' };

    expect(() => newUser().deactivate(employee, NOW)).toThrow(ForbiddenActionError);
  });

  it('does not let anyone deactivate themselves, before looking at roles', () => {
    const user = newUser({ id: companyAdmin.id, role: 'COMPANY_ADMIN' });

    expect(() => user.deactivate(companyAdmin, NOW)).toThrow(CannotDeactivateSelfError);
  });

  it('changes nothing on a user that is already deactivated', () => {
    const user = newUser();
    user.deactivate(companyAdmin, NOW);

    expect(user.deactivate(companyAdmin, new Date('2026-12-02T12:00:00Z'))).toBe(false);
    expect(user.toState()).toMatchObject({ deactivatedAt: NOW, updatedAt: NOW });
  });

  it('still checks permission on a user that is already deactivated', () => {
    const user = newUser({ role: 'COMPANY_ADMIN' });
    user.deactivate(buildingAdmin, NOW);

    expect(() => user.deactivate(companyAdmin, NOW)).toThrow(ForbiddenActionError);
  });
});

describe('User.restore', () => {
  it('rebuilds the user from its saved state', () => {
    const state = { ...newUser().toState(), isActive: false, deactivatedAt: NOW };

    expect(User.restore(state).toState()).toEqual(state);
  });
});
