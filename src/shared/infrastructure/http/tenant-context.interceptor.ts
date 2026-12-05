import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { from, lastValueFrom, type Observable } from 'rxjs';

import { TenantContext } from '../database/tenant-context';
import type { AuthenticatedRequest } from './authenticated-user';

// Runs each authenticated request inside the caller's tenant, so TenantDatabase
// knows who is calling, checks they are still active and lets RLS filter every query
// of that request by their company and role.
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(@Inject(TenantContext) private readonly tenants: TenantContext) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (user === undefined) {
      return next.handle();
    }

    const tenant = { userId: user.id, companyId: user.companyId, role: user.role };

    return from(this.tenants.run(tenant, () => lastValueFrom(next.handle())));
  }
}
