import type { Actor } from '../../../../shared/domain/actor';
import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { EmailAlreadyInUseError } from '../../domain/errors/email-already-in-use.error';
import { ForbiddenActionError } from '../../domain/errors/forbidden-action.error';
import { InvalidPasswordError } from '../../domain/errors/invalid-password.error';
import { InMemoryCompanyRepository } from '../../infrastructure/in-memory-company.repository';
import { InMemoryUserRepository } from '../../infrastructure/in-memory-user.repository';
import type { PasswordHasher } from '../ports/password-hasher';
import { CreateUserCommand, type CreateUserData } from './create-user.command';
import { CreateUserHandler } from './create-user.handler';
import { acmeAdmin, acmeEmployee, buildingAdmin, company, NOW } from '../../testing/fixtures';

class FakePasswordHasher implements PasswordHasher {
  readonly hashed: string[] = [];

  hash(password: string): Promise<string> {
    this.hashed.push(password);

    return Promise.resolve(`hashed:${password}`);
  }

  verify(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

async function setup() {
  const companies = new InMemoryCompanyRepository();
  const users = new InMemoryUserRepository();
  const passwords = new FakePasswordHasher();
  const unitOfWork = new RecordingUnitOfWork();
  let next = 0;

  await companies.add(company('acme', 'Acme'));
  await companies.add(company('beta', 'Beta'));
  const closed = company('closed', 'Closed');
  closed.deactivate(NOW);
  await companies.add(closed);

  const handler = new CreateUserHandler(
    unitOfWork,
    companies,
    users,
    passwords,
    { now: () => NOW },
    { generate: () => `user-${String((next += 1))}` },
  );

  return { companies, users, passwords, unitOfWork, handler };
}

function command(actor: Actor, overrides: Partial<CreateUserData> = {}): CreateUserCommand {
  return new CreateUserCommand({
    actor,
    companyId: 'acme',
    name: 'Bruno Lima',
    email: 'Bruno@Acme.com',
    password: 'Initial-Passw0rd',
    role: 'EMPLOYEE',
    ...overrides,
  });
}

describe('CreateUserHandler', () => {
  it('creates an active user and returns its id', async () => {
    const { users, handler } = await setup();

    const id = await handler.execute(command(buildingAdmin, { role: 'COMPANY_ADMIN' }));

    expect(id).toBe('user-1');
    expect((await users.findById('acme', 'user-1'))?.toState()).toEqual({
      id: 'user-1',
      companyId: 'acme',
      name: 'Bruno Lima',
      email: 'bruno@acme.com',
      role: 'COMPANY_ADMIN',
      isActive: true,
      deactivatedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('hands the repository the hash of the password, never the password', async () => {
    const { users, handler } = await setup();

    const id = await handler.execute(command(acmeAdmin));

    expect(users.passwordHashOf(id)).toBe('hashed:Initial-Passw0rd');
  });

  it('holds the company and adds the user in one transaction of that company', async () => {
    const { companies, unitOfWork, handler } = await setup();
    const hold = jest.spyOn(companies, 'findByIdForShare');

    await handler.execute(command(acmeAdmin));

    expect(unitOfWork.companies).toEqual(['acme']);
    expect(hold).toHaveBeenCalledWith('acme');
  });

  it('lets a company admin create an employee in their own company', async () => {
    const { users, handler } = await setup();

    const id = await handler.execute(command(acmeAdmin));

    expect((await users.findById('acme', id))?.isActive).toBe(true);
  });

  it('does not let a company admin create another company admin, and hashes nothing', async () => {
    const { passwords, unitOfWork, handler } = await setup();

    await expect(
      handler.execute(command(acmeAdmin, { role: 'COMPANY_ADMIN' })),
    ).rejects.toBeInstanceOf(ForbiddenActionError);
    expect(passwords.hashed).toEqual([]);
    expect(unitOfWork.companies).toEqual([]);
  });

  it('refuses a password of 11 characters without hashing it', async () => {
    const { users, passwords, handler } = await setup();

    await expect(
      handler.execute(command(buildingAdmin, { password: 'x'.repeat(11) })),
    ).rejects.toBeInstanceOf(InvalidPasswordError);
    expect(passwords.hashed).toEqual([]);
    expect(await users.findById('acme', 'user-1')).toBeUndefined();
  });

  it('accepts a password of exactly 12 characters', async () => {
    const { passwords, handler } = await setup();

    await handler.execute(command(buildingAdmin, { password: 'x'.repeat(12) }));

    expect(passwords.hashed).toEqual(['x'.repeat(12)]);
  });

  it('does not let an employee create anyone', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command(acmeEmployee))).rejects.toBeInstanceOf(
      ForbiddenActionError,
    );
  });

  it('answers a company admin as if another company did not exist', async () => {
    const { handler } = await setup();

    await expect(
      handler.execute(command(acmeAdmin, { companyId: 'beta', role: 'COMPANY_ADMIN' })),
    ).rejects.toBeInstanceOf(CompanyNotFoundError);
  });

  it.each(['missing', 'closed'])('rejects a company that is %s', async (companyId) => {
    const { handler } = await setup();

    await expect(handler.execute(command(buildingAdmin, { companyId }))).rejects.toBeInstanceOf(
      CompanyNotFoundError,
    );
  });

  it('passes on the conflict of an email already in use', async () => {
    const { handler } = await setup();
    await handler.execute(command(buildingAdmin));

    await expect(
      handler.execute(command(buildingAdmin, { email: ' BRUNO@acme.com' })),
    ).rejects.toBeInstanceOf(EmailAlreadyInUseError);
  });
});
