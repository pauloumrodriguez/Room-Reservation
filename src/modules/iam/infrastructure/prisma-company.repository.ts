import { violatedUniqueIndex } from '../../../shared/infrastructure/database/postgres-error-code';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import { Company, type CompanyState } from '../domain/company';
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

  // company_lock() reads the company FOR SHARE, and only inside the company the
  // transaction acts in. The lock lasts until the transaction ends, so this is called
  // inside the unit of work of the command.
  async findByIdForShare(companyId: string): Promise<Company | undefined> {
    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<CompanyState[]>`
        SELECT id, name, is_active AS "isActive", deactivated_at AS "deactivatedAt",
               created_at AS "createdAt", updated_at AS "updatedAt"
        FROM company_lock(${companyId}::uuid)`,
    );

    return rows[0] === undefined ? undefined : Company.restore(rows[0]);
  }
}
