import type { UserRole } from '../../../shared/domain/user-role';

// An inactive room cannot be booked. Only the building admin, who can turn it back on,
// sees it; for everyone else it does not exist.
export function canSeeInactiveRooms(role: UserRole): boolean {
  return role === 'BUILDING_ADMIN';
}

export function canSeeRoom(room: { isActive: boolean }, role: UserRole): boolean {
  return room.isActive || canSeeInactiveRooms(role);
}
