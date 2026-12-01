import type { Page, PageRequest } from '../../../../shared/application/pagination';
import type { CompanyUserRole } from '../../domain/user';

export interface UserView {
  id: string;
  name: string;
  email: string;
  role: CompanyUserRole;
  companyId: string;
  isActive: boolean;
}

// What an employee sees of a coworker: enough to invite them to a booking.
export type UserSummary = Pick<UserView, 'id' | 'name' | 'email'>;

export interface UserFilter {
  isActive?: boolean;
  // Part of the name or of the email, ignoring case.
  search?: string;
}

export interface UserReader {
  findById(companyId: string, userId: string): Promise<UserView | undefined>;
  list(companyId: string, filter: UserFilter, page: PageRequest): Promise<Page<UserView>>;
}
