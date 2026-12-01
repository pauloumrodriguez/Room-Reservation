import { canManage } from './user-management';

describe('canManage', () => {
  it.each([
    ['BUILDING_ADMIN', 'COMPANY_ADMIN'],
    ['BUILDING_ADMIN', 'EMPLOYEE'],
    ['COMPANY_ADMIN', 'EMPLOYEE'],
  ] as const)('lets a %s manage a %s', (actor, target) => {
    expect(canManage(actor, target)).toBe(true);
  });

  it.each([
    ['COMPANY_ADMIN', 'COMPANY_ADMIN'],
    ['EMPLOYEE', 'EMPLOYEE'],
    ['EMPLOYEE', 'COMPANY_ADMIN'],
  ] as const)('does not let a %s manage a %s', (actor, target) => {
    expect(canManage(actor, target)).toBe(false);
  });

  it.each(['BUILDING_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE'] as const)(
    'does not let a %s manage a BUILDING_ADMIN, which only the seed creates',
    (actor) => {
      expect(canManage(actor, 'BUILDING_ADMIN')).toBe(false);
    },
  );
});
