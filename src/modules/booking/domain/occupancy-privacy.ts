import type { BookingActor } from './booking-actor';

// The privacy rule of the occupancy grid: the details of a booking (title, organizer
// and guest count) only reach users of the same company. Everyone else sees only the
// time the booking takes, and so does the building admin, who belongs to no company.
// Returns the company whose bookings show details, or null for none.
export function detailsCompanyFor(actor: BookingActor): string | null {
  return actor.role === 'BUILDING_ADMIN' ? null : actor.companyId;
}
