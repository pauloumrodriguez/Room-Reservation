// Runs several writes as one: every change inside the work is kept, or none is.
export interface UnitOfWork {
  // The work runs with the caller's own tenant, for data that belongs to no company,
  // such as the rooms of the building.
  run<T>(work: () => Promise<T>): Promise<T>;

  // The work runs inside the given company, so the tenant rules of the database still
  // apply; only the building admin may act inside a company other than their own.
  runInCompany<T>(companyId: string, work: () => Promise<T>): Promise<T>;
}
