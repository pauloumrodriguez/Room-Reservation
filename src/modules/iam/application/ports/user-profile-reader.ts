import type { UserRole } from '../../../../shared/domain/user-role';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  companyId: string | null;
}

export interface UserProfileReader {
  findById(userId: string): Promise<UserProfile | undefined>;
}
