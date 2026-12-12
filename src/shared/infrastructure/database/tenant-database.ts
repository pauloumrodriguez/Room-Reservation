import { AsyncLocalStorage } from 'node:async_hooks';

import type { UnitOfWork } from '../../application/unit-of-work';
import { Prisma, type PrismaClient } from '../../../generated/prisma/client';
import { CompanyOutOfReachError } from './company-out-of-reach.error';
import { DatabaseBusyError } from './database-busy.error';
import { InactiveActorError } from './inactive-actor.error';
import { NestedTransactionError } from './nested-transaction.error';
import { isWorthRetrying } from './postgres-error-code';
import type { Tenant, TenantContext } from './tenant-context';

export type TenantTransaction = Prisma.TransactionClient;

// What a transaction records about who is calling. Login and refresh have no caller yet,
// and no company or role for RLS to match.
type Session = Omit<Tenant, 'role'> & { role: Tenant['role'] | null };

const ANONYMOUS: Session = { userId: null, companyId: null, role: null };

// What a transaction was opened for.
//   read: started by a repository outside a unit of work. It only asks whether the
//     caller is active, and the database refuses any write or row lock inside it.
//   command: a unit of work. It holds the caller and their company until it ends.
//   anonymous: login, refresh and logout, which have no caller.
type Purpose = 'read' | 'command' | 'anonymous';

interface OpenTransaction {
  tx: TenantTransaction;
  purpose: Purpose;
}

// Every query of the API goes through here. Each transaction starts by switching to
// the app_user role and recording the tenant, so the RLS policies filter every row,
// and by checking the caller and their company, so a deactivated one goes no further.
// A transaction with no tenant switches to app_auth instead, the role of login.
// The third argument of set_config (true) scopes the values to this transaction:
// the pooled connection goes back clean, ready for a request from another company.
export class TenantDatabase implements UnitOfWork {
  // The transaction in progress in this async flow. A repository called inside a
  // unit of work joins it instead of opening its own, so all of them commit together.
  private readonly openTransaction = new AsyncLocalStorage<OpenTransaction>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly context: TenantContext,
  ) {}

  // What every repository calls. Inside a transaction in progress the work joins it.
  // Outside one it is a read: a command asks for a unit of work first, so a handler
  // that forgets to gets its write refused by the database instead of written by a
  // caller nobody held.
  async transaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    const open = this.openTransaction.getStore();

    if (open !== undefined) {
      return await work(open.tx);
    }

    return await this.start(this.context.current(), 'read', work);
  }

  // One transaction with the caller's own tenant. Every repository called inside the
  // work joins it, so their writes commit together. A unit of work asked for inside
  // another one joins it too.
  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.openTransaction.getStore()?.purpose === 'command') {
      return await work();
    }

    this.assertNoneInProgress();

    return await this.start(this.context.current(), 'command', () => work());
  }

  // For login, refresh and logout, which run before anyone is identified. They run as
  // app_auth, which has no access to the tables of the tenants: the only ways in are the
  // SECURITY DEFINER functions made for authentication and the refresh_tokens table.
  async anonymousTransaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    this.assertNoneInProgress();

    return await this.start(ANONYMOUS, 'anonymous', work);
  }

  // One transaction inside the given company, with the caller's role. The bookings
  // policy only lets a write through for the company in app.company_id, so this is
  // how the BUILDING_ADMIN cancels the bookings of a company it deactivates. Anyone
  // else stays inside their own company.
  async runInCompany<T>(companyId: string, work: () => Promise<T>): Promise<T> {
    this.assertNoneInProgress();

    const tenant = this.context.current();

    if (tenant.role !== 'BUILDING_ADMIN' && tenant.companyId !== companyId) {
      throw new CompanyOutOfReachError();
    }

    return await this.start({ ...tenant, companyId }, 'command', () => work());
  }

  // A transaction with another tenant or another purpose cannot join the one in
  // progress, and one of its own would be a second connection that commits by itself.
  private assertNoneInProgress(): void {
    if (this.openTransaction.getStore() !== undefined) {
      throw new NestedTransactionError();
    }
  }

  // The limits of the connection (prisma-client.ts) end a transaction that waits too
  // long, and PostgreSQL ends one of two that wait for each other. Whatever the reason,
  // the caller is told the same thing: try again.
  private async start<T>(
    session: Session,
    purpose: Purpose,
    work: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.enter(tx, session, purpose);

        return await this.openTransaction.run({ tx, purpose }, () => work(tx));
      });
    } catch (error) {
      throw isWorthRetrying(error) ? new DatabaseBusyError({ cause: error }) : error;
    }
  }

  // set_config('role', ...) is SET LOCAL ROLE in function form. With a caller, the same
  // round trip records the tenant and then checks the caller: the CTE runs first, so the
  // function already sees the values it reads. A command calls app_lock_actor(), which
  // also holds the caller and their company until the transaction ends.
  private async enter(
    tx: TenantTransaction,
    { userId, companyId, role }: Session,
    purpose: Purpose,
  ): Promise<void> {
    // No role is login, refresh or logout. A role with no caller is a script of the
    // operator, such as the seed, which writes as a tenant.
    const databaseRole = role === null ? 'app_auth' : 'app_user';
    const settings = Prisma.sql`
      SELECT set_config('role', ${databaseRole}, true),
             set_config('app.company_id', ${companyId ?? ''}, true),
             set_config('app.role', ${role ?? ''}, true),
             set_config('app.user_id', ${userId ?? ''}, true),
             set_config('transaction_read_only', ${purpose === 'read' ? 'on' : 'off'}, true)`;

    if (userId === null) {
      await tx.$executeRaw(settings);
      return;
    }

    const actor =
      purpose === 'command' ? Prisma.sql`app_lock_actor()` : Prisma.sql`app_check_actor()`;
    const [caller] = await tx.$queryRaw<{ active: boolean }[]>`
      WITH tenant AS MATERIALIZED (${settings})
      SELECT ${actor} AS active FROM tenant`;

    if (caller?.active !== true) {
      throw new InactiveActorError();
    }
  }
}
