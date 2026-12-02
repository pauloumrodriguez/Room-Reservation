import { Company } from './company';

const CREATED_AT = new Date('2026-11-30T12:00:00Z');
const NOW = new Date('2026-12-01T12:00:00Z');

function newCompany(): Company {
  return Company.create({ id: 'company-1', name: '  Acme Inc ', now: CREATED_AT });
}

describe('Company.create', () => {
  it('creates an active company with a trimmed name', () => {
    expect(newCompany().toState()).toEqual({
      id: 'company-1',
      name: 'Acme Inc',
      isActive: true,
      deactivatedAt: null,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });
  });
});

describe('Company.deactivate', () => {
  it('deactivates the company and records when', () => {
    const company = newCompany();

    expect(company.deactivate(NOW)).toBe(true);
    expect(company.toState()).toMatchObject({
      isActive: false,
      deactivatedAt: NOW,
      updatedAt: NOW,
    });
  });

  it('changes nothing on a company that is already deactivated', () => {
    const company = newCompany();
    company.deactivate(NOW);
    const later = new Date('2026-12-02T12:00:00Z');

    expect(company.deactivate(later)).toBe(false);
    expect(company.toState()).toMatchObject({ deactivatedAt: NOW, updatedAt: NOW });
  });
});

describe('Company.restore', () => {
  it('rebuilds the company from its saved state', () => {
    const state = { ...newCompany().toState(), isActive: false, deactivatedAt: NOW };

    expect(Company.restore(state).toState()).toEqual(state);
  });
});
