import type { BookingActor } from './booking-actor';
import { detailsCompanyFor } from './occupancy-privacy';

describe('detailsCompanyFor', () => {
  it('shows an employee the details of the bookings of their own company', () => {
    const employee: BookingActor = { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' };

    expect(detailsCompanyFor(employee)).toBe('acme');
  });

  it('shows a company admin the details of the bookings of their own company', () => {
    const companyAdmin: BookingActor = {
      id: 'acme-admin',
      companyId: 'acme',
      role: 'COMPANY_ADMIN',
    };

    expect(detailsCompanyFor(companyAdmin)).toBe('acme');
  });

  it('shows the building admin no details at all', () => {
    const buildingAdmin: BookingActor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };

    expect(detailsCompanyFor(buildingAdmin)).toBeNull();
  });
});
