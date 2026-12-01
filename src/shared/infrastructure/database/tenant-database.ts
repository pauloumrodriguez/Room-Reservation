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

    return await this.run(tenant.companyId ?? '', tenant.role, work);
  }

  // For login and refresh, which run before anyone is identified. RLS then shows no
  // company and no user: the only ways in are the SECURITY DEFINER functions made for
  // authentication and the refresh_tokens table.
  async anonymousTransaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    return await this.run('', '', work);
  }

  private async run<T>(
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

      return work(tx);
    });
  }
}
