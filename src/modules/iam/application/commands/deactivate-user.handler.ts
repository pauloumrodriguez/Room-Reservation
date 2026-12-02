import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import { UserNotFoundError } from '../../domain/errors/user-not-found.error';
import type { UserRepository } from '../../domain/user.repository';
import { assertCanReachCompany } from '../company-reach';
import type { RefreshTokenStore } from '../ports/refresh-token-store';
import type { UpcomingBookingsReleaser } from '../ports/upcoming-bookings-releaser';
import type { DeactivateUserCommand } from './deactivate-user.command';

// The user, their sessions and their upcoming bookings change in one transaction.
export class DeactivateUserHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenStore,
    private readonly bookings: UpcomingBookingsReleaser,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeactivateUserCommand): Promise<void> {
    const { actor, companyId, userId } = command.data;

    assertCanReachCompany(actor, companyId);

    const now = this.clock.now();

    await this.unitOfWork.runInCompany(companyId, async () => {
      const user = await this.users.findById(companyId, userId);

      if (user === undefined) {
        throw new UserNotFoundError();
      }

      if (!user.deactivate(actor, now)) {
        return;
      }

      await this.users.save(user);
      await this.refreshTokens.revokeAllOfUsers([user.id], now);
      await this.bookings.releaseUser(user.id, now);
    });
  }
}
