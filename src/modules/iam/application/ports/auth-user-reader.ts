import type { UserRole } from '../../../../shared/domain/user-role';

// What authentication needs to know about a user. isActive is false when the user
// or their company was deactivated.
export interface AuthUser {
  id: string;
  companyId: string | null;
  role: UserRole;
  isActive: boolean;
}

export interface AuthUserWithPassword extends AuthUser {
  passwordHash: string;
}

export interface AuthUserReader {
  findByEmail(email: string): Promise<AuthUserWithPassword | undefined>;
  findById(userId: string): Promise<AuthUser | undefined>;
}
