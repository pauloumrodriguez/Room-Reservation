import type { UnitOfWork } from '../application/unit-of-work';

// Runs the work right away and remembers the transactions it was asked for: how many
// with run, and the company of each runInCompany. While a piece of work runs, inside
// is true, so a fake can tell whether it was called within the transaction. The
// all-or-nothing part is a database matter, covered by the integration tests.
// tsconfig.build.json keeps the testing folders out of the build.
export class RecordingUnitOfWork implements UnitOfWork {
  runs = 0;
  inside = false;
  readonly companies: string[] = [];

  async run<T>(work: () => Promise<T>): Promise<T> {
    this.runs += 1;

    return await this.within(work);
  }

  async runInCompany<T>(companyId: string, work: () => Promise<T>): Promise<T> {
    this.companies.push(companyId);

    return await this.within(work);
  }

  private async within<T>(work: () => Promise<T>): Promise<T> {
    this.inside = true;

    try {
      return await work();
    } finally {
      this.inside = false;
    }
  }
}
