import { CompanyNotFoundError } from '../../domain/errors/company-not-found.error';
import { acmeAdmin, buildingAdmin } from '../../testing/fixtures';
import type { CompanyReader, CompanyView } from '../ports/company-reader';
import { GetCompanyHandler } from './get-company.handler';
import { GetCompanyQuery } from './get-company.query';

const BETA: CompanyView = {
  id: 'beta',
  name: 'Beta',
  isActive: false,
  createdAt: new Date('2026-11-30T12:00:00Z'),
};

const reader: CompanyReader = {
  findById: (companyId) => Promise.resolve(companyId === BETA.id ? BETA : undefined),
  list: () => Promise.reject(new Error('not used')),
};

describe('GetCompanyHandler', () => {
  const handler = new GetCompanyHandler(reader);

  it('shows the building admin any company, even a deactivated one', async () => {
    await expect(
      handler.execute(new GetCompanyQuery({ actor: buildingAdmin, companyId: 'beta' })),
    ).resolves.toEqual(BETA);
  });

  it('rejects a company that does not exist', async () => {
    await expect(
      handler.execute(new GetCompanyQuery({ actor: buildingAdmin, companyId: 'missing' })),
    ).rejects.toBeInstanceOf(CompanyNotFoundError);
  });

  it('answers a company admin as if another company did not exist', async () => {
    await expect(
      handler.execute(new GetCompanyQuery({ actor: acmeAdmin, companyId: 'beta' })),
    ).rejects.toBeInstanceOf(CompanyNotFoundError);
  });
});
