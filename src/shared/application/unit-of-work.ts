// Runs several writes as one: every change inside the work is kept, or none is.
// The work runs inside the given company, so the tenant rules of the database still
// apply; only the building admin may act inside a company other than their own.
export interface UnitOfWork {
  runInCompany<T>(companyId: string, work: () => Promise<T>): Promise<T>;
}
