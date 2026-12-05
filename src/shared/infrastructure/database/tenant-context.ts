import { AsyncLocalStorage } from 'node:async_hooks';

import type { UserRole } from '../../../generated/prisma/enums';
import { MissingTenantContextError } from './missing-tenant-context.error';

export interface Tenant {
  // The caller, whom every transaction checks is still active. Null only for the
  // operator's own scripts, such as the seed of the first BUILDING_ADMIN: a request
  // always has one.
  userId: string | null;
  companyId: string | null;
  role: UserRole;
}

// Holds who is calling for the whole async flow of a request, so repositories
// do not need the tenant as a parameter. With no tenant it fails instead of
// running unfiltered: the same "fail closed" rule as the RLS policies.
export class TenantContext {
  private readonly storage = new AsyncLocalStorage<Tenant>();

  run<T>(tenant: Tenant, work: () => Promise<T>): Promise<T> {
    return this.storage.run(tenant, work);
  }

  current(): Tenant {
    const tenant = this.storage.getStore();

    if (tenant === undefined) {
      throw new MissingTenantContextError();
    }

    return tenant;
  }
}
