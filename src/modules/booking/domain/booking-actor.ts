export type UserRole = 'BUILDING_ADMIN' | 'COMPANY_ADMIN' | 'EMPLOYEE';

export interface BookingActor {
  id: string;
  companyId: string | null;
  role: UserRole;
}
