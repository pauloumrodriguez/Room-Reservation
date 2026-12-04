import { Module } from '@nestjs/common';

import { TenantDatabase } from '../../shared/infrastructure/database/tenant-database';
import { SystemClock } from '../../shared/infrastructure/system-clock';
import { UuidV7Generator } from '../../shared/infrastructure/uuid-v7-generator';
import { CancelBookingHandler } from './application/commands/cancel-booking.handler';
import { CreateBookingHandler } from './application/commands/create-booking.handler';
import { UpdateBookingHandler } from './application/commands/update-booking.handler';
import { GetBookingHandler } from './application/queries/get-booking.handler';
import { GetCompanyBookingsHandler } from './application/queries/get-company-bookings.handler';
import { ListRoomAvailabilityHandler } from './application/queries/list-room-availability.handler';
import { ReleaseUpcomingBookings } from './application/release-upcoming-bookings';
import { AvailabilityController } from './infrastructure/http/availability.controller';
import { BookingsController } from './infrastructure/http/bookings.controller';
import { PrismaAvailabilityReader } from './infrastructure/prisma-availability-reader';
import { PrismaBookingViewReader } from './infrastructure/prisma-booking-view-reader';
import { PrismaBookingRepository } from './infrastructure/prisma-booking.repository';
import { PrismaIdempotencyKeys } from './infrastructure/prisma-idempotency-keys';
import { PrismaRoomReader } from './infrastructure/prisma-room-reader';
import { PrismaUserDirectory } from './infrastructure/prisma-user-directory';

// Bookings and the occupancy grid of a day, plus what the other modules need from
// bookings: the IAM module releases the upcoming bookings of a company or a user it
// deactivates. The API reaches this module, and its controllers, through that import.
// TenantDatabase is the unit of work of the booking commands.
@Module({
  controllers: [BookingsController, AvailabilityController],
  providers: [
    { provide: SystemClock, useFactory: () => new SystemClock() },
    { provide: UuidV7Generator, useFactory: () => new UuidV7Generator() },
    {
      provide: PrismaBookingRepository,
      useFactory: (database: TenantDatabase) => new PrismaBookingRepository(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaRoomReader,
      useFactory: (database: TenantDatabase) => new PrismaRoomReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaUserDirectory,
      useFactory: (database: TenantDatabase) => new PrismaUserDirectory(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaIdempotencyKeys,
      useFactory: (database: TenantDatabase) => new PrismaIdempotencyKeys(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaBookingViewReader,
      useFactory: (database: TenantDatabase) => new PrismaBookingViewReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaAvailabilityReader,
      useFactory: (database: TenantDatabase) => new PrismaAvailabilityReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: CreateBookingHandler,
      useFactory: (
        database: TenantDatabase,
        bookings: PrismaBookingRepository,
        rooms: PrismaRoomReader,
        users: PrismaUserDirectory,
        idempotencyKeys: PrismaIdempotencyKeys,
        clock: SystemClock,
        ids: UuidV7Generator,
      ) => new CreateBookingHandler(database, bookings, rooms, users, idempotencyKeys, clock, ids),
      inject: [
        TenantDatabase,
        PrismaBookingRepository,
        PrismaRoomReader,
        PrismaUserDirectory,
        PrismaIdempotencyKeys,
        SystemClock,
        UuidV7Generator,
      ],
    },
    {
      provide: UpdateBookingHandler,
      useFactory: (
        database: TenantDatabase,
        bookings: PrismaBookingRepository,
        rooms: PrismaRoomReader,
        users: PrismaUserDirectory,
        clock: SystemClock,
      ) => new UpdateBookingHandler(database, bookings, rooms, users, clock),
      inject: [
        TenantDatabase,
        PrismaBookingRepository,
        PrismaRoomReader,
        PrismaUserDirectory,
        SystemClock,
      ],
    },
    {
      provide: CancelBookingHandler,
      useFactory: (
        database: TenantDatabase,
        bookings: PrismaBookingRepository,
        clock: SystemClock,
      ) => new CancelBookingHandler(database, bookings, clock),
      inject: [TenantDatabase, PrismaBookingRepository, SystemClock],
    },
    {
      provide: GetBookingHandler,
      useFactory: (reader: PrismaBookingViewReader) => new GetBookingHandler(reader),
      inject: [PrismaBookingViewReader],
    },
    {
      provide: GetCompanyBookingsHandler,
      useFactory: (reader: PrismaBookingViewReader) => new GetCompanyBookingsHandler(reader),
      inject: [PrismaBookingViewReader],
    },
    {
      provide: ReleaseUpcomingBookings,
      useFactory: (bookings: PrismaBookingRepository) => new ReleaseUpcomingBookings(bookings),
      inject: [PrismaBookingRepository],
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
