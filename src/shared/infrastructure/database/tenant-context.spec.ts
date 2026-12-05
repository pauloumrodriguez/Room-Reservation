import { MissingTenantContextError } from './missing-tenant-context.error';
import { TenantContext, type Tenant } from './tenant-context';

const ACME: Tenant = { userId: 'user-ana', companyId: 'company-acme', role: 'EMPLOYEE' };
const BETA: Tenant = { userId: 'user-eva', companyId: 'company-beta', role: 'COMPANY_ADMIN' };

describe('TenantContext', () => {
  let context: TenantContext;

  beforeEach(() => {
    context = new TenantContext();
  });

  it('returns the tenant of the current run', async () => {
    const tenant = await context.run(ACME, () => Promise.resolve(context.current()));

    expect(tenant).toEqual(ACME);
  });

  it('fails when there is no tenant', () => {
    expect(() => context.current()).toThrow(MissingTenantContextError);
  });

  it('forgets the tenant once the run is over', async () => {
    await context.run(ACME, () => Promise.resolve());

    expect(() => context.current()).toThrow(MissingTenantContextError);
  });

  it('keeps concurrent runs apart', async () => {
    const tenantAfterDelay = async (tenant: Tenant, delayMs: number): Promise<Tenant> =>
      context.run(tenant, async () => {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return context.current();
      });

    const [first, second] = await Promise.all([
      tenantAfterDelay(ACME, 20),
      tenantAfterDelay(BETA, 5),
    ]);

    expect(first).toEqual(ACME);
    expect(second).toEqual(BETA);
  });
});
