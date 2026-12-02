import { violatedUniqueIndex } from '../../../shared/infrastructure/database/postgres-error-code';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import { Company } from '../domain/company';
import type { CompanyRepository } from '../domain/company.repository';
import { CompanyNameAlreadyInUseError } from '../domain/errors/company-name-already-in-use.error';

// The partial unique index on lower(name) WHERE is_active decides name conflicts,
// so two simultaneous POSTs with the same name cannot both get through.
const ACTIVE_NAME_INDEX = 'companies_active_name_uq';

export class PrismaCompanyRepository implements CompanyRepository {
  constructor(private readonly database: TenantDatabase) {}

  async add(company: Company): Promise<void> {
    try {
      await this.database.transaction((tx) => tx.company.create({ data: company.toState() }));
    } catch (error) {
      if (violatedUniqueIndex(error) === ACTIVE_NAME_INDEX) {
        throw new CompanyNameAlreadyInUseError();
      }

      throw error;
    }
  }

  async save(company: Company): Promise<void> {
    const { isActive, deactivatedAt, updatedAt } = company.toState();

    await this.database.transaction((tx) =>
      tx.company.update({
        where: { id: company.id },
        data: { isActive, deactivatedAt, updatedAt },
      }),
    );
  }

  async findById(companyId: string): Promise<Company | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.company.findUnique({
        where: { id: companyId },
        select: {
          id: true,
          name: true,
          isActive: true,
          deactivatedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    );

    return row === null ? undefined : Company.restore(row);
  }
}
