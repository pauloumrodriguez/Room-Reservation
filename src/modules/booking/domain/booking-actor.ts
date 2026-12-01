import type { UserRole } from '../../../shared/domain/user-role';

export interface BookingActor {
  id: string;
  companyId: string | null;
  role: UserRole;
}
