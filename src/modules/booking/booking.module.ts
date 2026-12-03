import { Module } from '@nestjs/common';

import { TenantDatabase } from '../../shared/infrastructure/database/tenant-database';
import { ListRoomAvailabilityHandler } from './application/queries/list-room-availability.handler';
import { ReleaseUpcomingBookings } from './application/release-upcoming-bookings';
import { AvailabilityController } from './infrastructure/http/availability.controller';
import { PrismaAvailabilityReader } from './infrastructure/prisma-availability-reader';
import { PrismaBookingRepository } from './infrastructure/prisma-booking.repository';

// The occupancy grid of a day, and what the other modules need from bookings: the IAM
// module releases the upcoming bookings of a company or a user it deactivates. The
// API reaches this module, and its controller, through that import.
@Module({
  controllers: [AvailabilityController],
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
    {
      provide: PrismaAvailabilityReader,
      useFactory: (database: TenantDatabase) => new PrismaAvailabilityReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: ListRoomAvailabilityHandler,
      useFactory: (reader: PrismaAvailabilityReader) => new ListRoomAvailabilityHandler(reader),
      inject: [PrismaAvailabilityReader],
    },
  ],
  exports: [ReleaseUpcomingBookings],
})
export class BookingModule {}
