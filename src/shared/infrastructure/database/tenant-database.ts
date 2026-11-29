import type { Prisma, PrismaClient } from '../../../generated/prisma/client';
import type { TenantContext } from './tenant-context';

export type TenantTransaction = Prisma.TransactionClient;

// Every query of the API goes through here. Each transaction starts by switching to
// the app_user role and recording the tenant, so the RLS policies filter every row.
// The third argument of set_config (true) scopes the values to this transaction:
// the pooled connection goes back clean, ready for a request from another company.
export class TenantDatabase {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly context: TenantContext,
  ) {}

  async transaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    const tenant = this.context.current();

    return await this.prisma.$transaction(async (tx) => {
      // set_config('role', ...) is SET LOCAL ROLE in function form: one round trip for all three.
      await tx.$executeRaw`
        SELECT set_config('role', 'app_user', true),
               set_config('app.company_id', ${tenant.companyId ?? ''}, true),
               set_config('app.role', ${tenant.role}, true)`;

      return work(tx);
    });
  }
}
