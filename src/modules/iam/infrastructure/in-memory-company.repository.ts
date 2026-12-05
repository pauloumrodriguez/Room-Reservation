import { Company, type CompanyState } from '../domain/company';
import type { CompanyRepository } from '../domain/company.repository';
import { CompanyNameAlreadyInUseError } from '../domain/errors/company-name-already-in-use.error';

// For the handler tests. Mirrors the unique index on the name of active companies.
export class InMemoryCompanyRepository implements CompanyRepository {
  private readonly states = new Map<string, CompanyState>();

  add(company: Company): Promise<void> {
    const state = company.toState();
    const nameTaken = [...this.states.values()].some(
      (other) => other.isActive && other.name.toLowerCase() === state.name.toLowerCase(),
    );

    if (state.isActive && nameTaken) {
      return Promise.reject(new CompanyNameAlreadyInUseError());
    }

    this.states.set(state.id, state);

    return Promise.resolve();
  }

  save(company: Company): Promise<void> {
    this.states.set(company.id, company.toState());

    return Promise.resolve();
  }

  findById(companyId: string): Promise<Company | undefined> {
    const state = this.states.get(companyId);

    return Promise.resolve(state === undefined ? undefined : Company.restore(state));
  }

  // Nothing to hold in memory: the lock is a database matter, covered by integration tests.
  findByIdForShare(companyId: string): Promise<Company | undefined> {
    return this.findById(companyId);
  }
}
