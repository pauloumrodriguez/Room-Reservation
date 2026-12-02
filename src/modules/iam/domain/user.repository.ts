import type { User } from './user';

export interface UserRepository {
  // Throws EmailAlreadyInUseError when any user, of any company, has the same email.
  add(user: User): Promise<void>;
  save(user: User): Promise<void>;
  // Only a user of that company: the company in the route must match.
  findById(companyId: string, userId: string): Promise<User | undefined>;
  findActiveOfCompany(companyId: string): Promise<User[]>;
}
