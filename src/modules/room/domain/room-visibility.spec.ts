import { canSeeInactiveRooms, canSeeRoom } from './room-visibility';

describe('canSeeRoom', () => {
  it('shows an active room to everyone', () => {
    expect(canSeeRoom({ isActive: true }, 'EMPLOYEE')).toBe(true);
    expect(canSeeRoom({ isActive: true }, 'COMPANY_ADMIN')).toBe(true);
    expect(canSeeRoom({ isActive: true }, 'BUILDING_ADMIN')).toBe(true);
  });

  it('shows an inactive room only to the building admin', () => {
    expect(canSeeRoom({ isActive: false }, 'EMPLOYEE')).toBe(false);
    expect(canSeeRoom({ isActive: false }, 'COMPANY_ADMIN')).toBe(false);
    expect(canSeeRoom({ isActive: false }, 'BUILDING_ADMIN')).toBe(true);
  });
});

describe('canSeeInactiveRooms', () => {
  it('is true only for the building admin', () => {
    expect(canSeeInactiveRooms('EMPLOYEE')).toBe(false);
    expect(canSeeInactiveRooms('COMPANY_ADMIN')).toBe(false);
    expect(canSeeInactiveRooms('BUILDING_ADMIN')).toBe(true);
  });
});
