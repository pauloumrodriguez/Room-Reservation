import type { Clock } from '../../../../shared/application/clock';
import type { IdGenerator } from '../../../../shared/application/id-generator';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import { Company } from '../../domain/company';
import type { CompanyRepository } from '../../domain/company.repository';
import type { CreateCompanyCommand } from './create-company.command';

// Only the building admin gets here: the roles guard and the RLS policy both check it.
// A single write still runs inside a unit of work, as every command does: that is what
// holds the caller active until the company is saved.
export class CreateCompanyHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly companies: CompanyRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: CreateCompanyCommand): Promise<string> {
    const company = Company.create({
      id: this.ids.generate(),
      name: command.data.name,
      now: this.clock.now(),
    });

    await this.unitOfWork.run(() => this.companies.add(company));

    return company.id;
  }
}
