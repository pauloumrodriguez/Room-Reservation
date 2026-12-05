import type { Clock } from '../../../../shared/application/clock';
import type { IdGenerator } from '../../../../shared/application/id-generator';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import type { CompanyRepository } from '../../domain/company.repository';
import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { ForbiddenActionError } from '../../domain/errors/forbidden-action.error';
import { User } from '../../domain/user';
import { Password } from '../../domain/password';
import { canManage } from '../../domain/user-management';
import type { UserRepository } from '../../domain/user.repository';
import { assertCanReachCompany } from '../company-reach';
import type { PasswordHasher } from '../ports/password-hasher';
import type { CreateUserCommand } from './create-user.command';

// The company is checked and the user added in one transaction of that company, with
// the company held until it commits: a deactivation of the company waits, and then
// deactivates the new user along with the others.
export class CreateUserHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly companies: CompanyRepository,
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: CreateUserCommand): Promise<string> {
    const { actor, companyId, role } = command.data;

    assertCanReachCompany(actor, companyId);

    // Checked before hashing: Argon2 is slow on purpose, and a refused request
    // should not cost the server that work.
    if (!canManage(actor.role, role)) {
      throw new ForbiddenActionError();
    }

    return await this.unitOfWork.runInCompany(companyId, async () => {
      const company = await this.companies.findByIdForShare(companyId);

      if (company?.isActive !== true) {
        throw new CompanyNotFoundError();
      }

      // The rule of the password is checked before the hash, which only ever sees a
      // valid one. The hash runs inside the transaction: adding a user is rare, and the
      // company is held only for those milliseconds.
      const password = Password.create(command.data.password);

      const user = User.create({
        id: this.ids.generate(),
        companyId,
        name: command.data.name,
        email: command.data.email,
        passwordHash: await this.passwords.hash(password.value),
        role,
        now: this.clock.now(),
      });

      await this.users.add(user);

      return user.id;
    });
  }
}
