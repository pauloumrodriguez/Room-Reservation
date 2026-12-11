import { AsyncLocalStorage } from 'node:async_hooks';

import type { UnitOfWork } from '../../application/unit-of-work';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client';
import { CompanyOutOfReachError } from './company-out-of-reach.error';
import { InactiveActorError } from './inactive-actor.error';
import type { Tenant, TenantContext } from './tenant-context';

export type TenantTransaction = Prisma.TransactionClient;

// What a transaction records about who is calling. Login and refresh have no caller yet,
// and no company or role for RLS to match.
type Session = Omit<Tenant, 'role'> & { role: Tenant['role'] | null };

const ANONYMOUS: Session = { userId: null, companyId: null, role: null };

// Every query of the API goes through here. Each transaction starts by switching to
// the app_user role and recording the tenant, so the RLS policies filter every row,
// and by locking the caller and their company, so a deactivated one goes no further.
// A transaction with no tenant switches to app_auth instead, the role of login.
// The third argument of set_config (true) scopes the values to this transaction:
// the pooled connection goes back clean, ready for a request from another company.
export class TenantDatabase implements UnitOfWork {
  // The transaction in progress in this async flow. A repository called inside a
  // unit of work joins it instead of opening its own, so all of them commit together.
  private readonly openTransaction = new AsyncLocalStorage<TenantTransaction>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly context: TenantContext,
  ) {}

  async transaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    const open = this.openTransaction.getStore();

    if (open !== undefined) {
      return await work(open);
    }

    return await this.start(this.context.current(), work);
  }

  // One transaction with the caller's own tenant. Every repository called inside the
  // work joins it, so their writes commit together.
  async run<T>(work: () => Promise<T>): Promise<T> {
    return await this.transaction(() => work());
  }

  // For login, refresh and logout, which run before anyone is identified. They run as
  // app_auth, which has no access to the tables of the tenants: the only ways in are the
  // SECURITY DEFINER functions made for authentication and the refresh_tokens table.
  async anonymousTransaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    return await this.start(ANONYMOUS, work);
  }

  // One transaction inside the given company, with the caller's role. The bookings
  // policy only lets a write through for the company in app.company_id, so this is
  // how the BUILDING_ADMIN cancels the bookings of a company it deactivates. Anyone
  // else stays inside their own company.
  async runInCompany<T>(companyId: string, work: () => Promise<T>): Promise<T> {
    const tenant = this.context.current();

    if (tenant.role !== 'BUILDING_ADMIN' && tenant.companyId !== companyId) {
      throw new CompanyOutOfReachError();
    }

    return await this.start({ ...tenant, companyId }, () => work());
  }

  private async start<T>(
    session: Session,
    work: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    return await this.prisma.$transaction(async (tx) => {
      await this.enter(tx, session);

      return await this.openTransaction.run(tx, () => work(tx));
    });
  }

  // set_config('role', ...) is SET LOCAL ROLE in function form. With a caller, the same
  // round trip records the tenant and then locks and checks the caller: the CTE runs
  // first, so app_lock_actor() already sees the values it reads.
  private async enter(tx: TenantTransaction, { userId, companyId, role }: Session): Promise<void> {
    if (userId === null) {
      // No caller to check. With a role it is the seed script, which writes as a tenant;
      // without one it is login, refresh or logout.
      const databaseRole = role === null ? 'app_auth' : 'app_user';

      await tx.$executeRaw`
        SELECT set_config('role', ${databaseRole}, true),
               set_config('app.company_id', ${companyId ?? ''}, true),
               set_config('app.role', ${role ?? ''}, true)`;
      return;
    }

    const [caller] = await tx.$queryRaw<{ active: boolean }[]>`
      WITH tenant AS MATERIALIZED (
        SELECT set_config('role', 'app_user', true),
               set_config('app.company_id', ${companyId ?? ''}, true),
               set_config('app.role', ${role ?? ''}, true),
               set_config('app.user_id', ${userId}, true))
      SELECT app_lock_actor() AS active FROM tenant`;

    if (caller?.active !== true) {
      throw new InactiveActorError();
    }
  }
}
