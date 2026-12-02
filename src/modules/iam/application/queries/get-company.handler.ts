import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { assertCanReachCompany } from '../company-reach';
import type { CompanyReader, CompanyView } from '../ports/company-reader';
import type { GetCompanyQuery } from './get-company.query';

export class GetCompanyHandler {
  constructor(private readonly companies: CompanyReader) {}

  async execute(query: GetCompanyQuery): Promise<CompanyView> {
    const { actor, companyId } = query.data;

    assertCanReachCompany(actor, companyId);

    const company = await this.companies.findById(companyId);

    if (company === undefined) {
      throw new CompanyNotFoundError();
    }

    return company;
  }
}
