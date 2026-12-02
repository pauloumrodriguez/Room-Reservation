import type { Company } from './company';

export interface CompanyRepository {
  // Throws CompanyNameAlreadyInUseError when an active company has the same name.
  add(company: Company): Promise<void>;
  save(company: Company): Promise<void>;
  findById(companyId: string): Promise<Company | undefined>;
}
