import { AsyncLocalStorage } from 'node:async_hooks';

import type { UnitOfWork } from '../../application/unit-of-work';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client';
import { CompanyOutOfReachError } from './company-out-of-reach.error';
import type { TenantContext } from './tenant-context';

export type TenantTransaction = Prisma.TransactionClient;

// Every query of the API goes through here. Each transaction starts by switching to
// the app_user role and recording the tenant, so the RLS policies filter every row.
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

    const tenant = this.context.current();

    return await this.start(tenant.companyId ?? '', tenant.role, work);
  }

  // One transaction with the caller's own tenant. Every repository called inside the
  // work joins it, so their writes commit together.
  async run<T>(work: () => Promise<T>): Promise<T> {
    return await this.transaction(() => work());
  }

  // For login and refresh, which run before anyone is identified. RLS then shows no
  // company and no user: the only ways in are the SECURITY DEFINER functions made for
  // authentication and the refresh_tokens table.
  async anonymousTransaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    return await this.start('', '', work);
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

    return await this.start(companyId, tenant.role, () => work());
  }

  private async start<T>(
    companyId: string,
    role: string,
    work: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    return await this.prisma.$transaction(async (tx) => {
      // set_config('role', ...) is SET LOCAL ROLE in function form: one round trip for all three.
      await tx.$executeRaw`
        SELECT set_config('role', 'app_user', true),
               set_config('app.company_id', ${companyId}, true),
               set_config('app.role', ${role}, true)`;

      return await this.openTransaction.run(tx, () => work(tx));
    });
  }
}
