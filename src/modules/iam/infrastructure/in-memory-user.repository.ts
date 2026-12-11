import { EmailAlreadyInUseError } from '../domain/errors/email-already-in-use.error';
import { User, type UserState } from '../domain/user';
import type { UserRepository } from '../domain/user.repository';

// For the handler tests. Mirrors the unique index on the email, which counts every
// user ever created.
export class InMemoryUserRepository implements UserRepository {
  private readonly states = new Map<string, UserState>();
  private readonly passwordHashes = new Map<string, string>();

  add(user: User, passwordHash: string): Promise<void> {
    const state = user.toState();

    if ([...this.states.values()].some((other) => other.email === state.email)) {
      return Promise.reject(new EmailAlreadyInUseError());
    }

    this.states.set(state.id, state);
    this.passwordHashes.set(state.id, passwordHash);

    return Promise.resolve();
  }

  // For the tests: the repository itself has no way to read a hash back.
  passwordHashOf(userId: string): string | undefined {
    return this.passwordHashes.get(userId);
  }

  save(user: User): Promise<void> {
    this.states.set(user.id, user.toState());

    return Promise.resolve();
  }

  findById(companyId: string, userId: string): Promise<User | undefined> {
    const state = this.states.get(userId);

    return Promise.resolve(state?.companyId === companyId ? User.restore(state) : undefined);
  }

  findActiveOfCompany(companyId: string): Promise<User[]> {
    return Promise.resolve(
      [...this.states.values()]
        .filter((state) => state.companyId === companyId && state.isActive)
        .map((state) => User.restore(state)),
    );
  }
}
