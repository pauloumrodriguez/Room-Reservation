import type { Company } from './company';

export interface CompanyRepository {
  // Throws CompanyNameAlreadyInUseError when an active company has the same name.
  add(company: Company): Promise<void>;
  save(company: Company): Promise<void>;
  findById(companyId: string): Promise<Company | undefined>;
  // Reads the company and holds it until the transaction ends, so it cannot be
  // deactivated while a user is added to it. Only inside that company's transaction.
  findByIdForShare(companyId: string): Promise<Company | undefined>;
}
