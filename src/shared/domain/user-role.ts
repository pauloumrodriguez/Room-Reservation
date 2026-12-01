export const USER_ROLES = ['BUILDING_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE'] as const;

export type UserRole = (typeof USER_ROLES)[number];

export function isUserRole(value: unknown): value is UserRole {
  return USER_ROLES.some((role) => role === value);
}
