import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import type { CompanyRepository } from '../../domain/company.repository';
import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import type { UserRepository } from '../../domain/user.repository';
import type { RefreshTokenStore } from '../ports/refresh-token-store';
import type { UpcomingBookingsReleaser } from '../ports/upcoming-bookings-releaser';
import type { DeactivateCompanyCommand } from './deactivate-company.command';

// The company, its users, their sessions and its upcoming bookings all change in one
// transaction: a failure halfway leaves the company exactly as it was.
export class DeactivateCompanyHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly companies: CompanyRepository,
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenStore,
    private readonly bookings: UpcomingBookingsReleaser,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeactivateCompanyCommand): Promise<void> {
    const { actor, companyId } = command.data;
    const now = this.clock.now();

    await this.unitOfWork.runInCompany(companyId, async () => {
      const company = await this.companies.findById(companyId);

      if (company === undefined) {
        throw new CompanyNotFoundError();
      }

      if (!company.deactivate(now)) {
        return;
      }

      await this.companies.save(company);

      const users = await this.users.findActiveOfCompany(companyId);

      for (const user of users) {
        user.deactivate(actor, now);
        await this.users.save(user);
      }

      await this.refreshTokens.revokeAllOfUsers(
        users.map((user) => user.id),
        now,
      );
      await this.bookings.withdrawUpcomingOfCompany(companyId, now);
    });
  }
}
