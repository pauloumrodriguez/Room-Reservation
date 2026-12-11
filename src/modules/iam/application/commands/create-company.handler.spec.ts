import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { CompanyNameAlreadyInUseError } from '../../domain/errors/company-name-already-in-use.error';
import { InMemoryCompanyRepository } from '../../infrastructure/in-memory-company.repository';
import { CreateCompanyCommand } from './create-company.command';
import { CreateCompanyHandler } from './create-company.handler';

const NOW = new Date('2026-12-01T12:00:00Z');

function setup() {
  const unitOfWork = new RecordingUnitOfWork();
  const companies = new InMemoryCompanyRepository();
  const handler = new CreateCompanyHandler(
    unitOfWork,
    companies,
    { now: () => NOW },
    { generate: () => 'company-1' },
  );

  return { unitOfWork, companies, handler };
}

describe('CreateCompanyHandler', () => {
  it('creates an active company inside one unit of work and returns its id', async () => {
    const { unitOfWork, companies, handler } = setup();

    const id = await handler.execute(new CreateCompanyCommand({ name: 'Acme Inc' }));

    expect(id).toBe('company-1');
    expect(unitOfWork.runs).toBe(1);
    expect((await companies.findById('company-1'))?.toState()).toEqual({
      id: 'company-1',
      name: 'Acme Inc',
      isActive: true,
      deactivatedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('passes on the conflict of a name an active company already uses', async () => {
    const { handler } = setup();
    await handler.execute(new CreateCompanyCommand({ name: 'Acme Inc' }));

    await expect(
      handler.execute(new CreateCompanyCommand({ name: 'ACME INC' })),
    ).rejects.toBeInstanceOf(CompanyNameAlreadyInUseError);
  });
});
