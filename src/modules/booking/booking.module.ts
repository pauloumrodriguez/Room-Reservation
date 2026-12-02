import { Module } from '@nestjs/common';

import { TenantDatabase } from '../../shared/infrastructure/database/tenant-database';
import { ReleaseUpcomingBookings } from './application/release-upcoming-bookings';
import { PrismaBookingRepository } from './infrastructure/prisma-booking.repository';

// What the other modules need from bookings: the IAM module releases the upcoming
// bookings of a company or a user it deactivates.
@Module({
  providers: [
    {
      provide: PrismaBookingRepository,
      useFactory: (database: TenantDatabase) => new PrismaBookingRepository(database),
      inject: [TenantDatabase],
    },
    {
      provide: ReleaseUpcomingBookings,
      useFactory: (bookings: PrismaBookingRepository) => new ReleaseUpcomingBookings(bookings),
      inject: [PrismaBookingRepository],
    },
  ],
  exports: [ReleaseUpcomingBookings],
})
export class BookingModule {}
