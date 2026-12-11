import { Module } from '@nestjs/common';

import { TenantDatabase } from '../../shared/infrastructure/database/tenant-database';
import { SystemClock } from '../../shared/infrastructure/system-clock';
import { UuidV7Generator } from '../../shared/infrastructure/uuid-v7-generator';
import { ActivateRoomHandler } from './application/commands/activate-room.handler';
import { CreateRoomHandler } from './application/commands/create-room.handler';
import { DeactivateRoomHandler } from './application/commands/deactivate-room.handler';
import { UpdateRoomHandler } from './application/commands/update-room.handler';
import { GetRoomHandler } from './application/queries/get-room.handler';
import { ListRoomsHandler } from './application/queries/list-rooms.handler';
import { RoomsController } from './infrastructure/http/rooms.controller';
import { PrismaRoomCatalog } from './infrastructure/prisma-room-catalog';
import { PrismaRoomRepository } from './infrastructure/prisma-room.repository';
import { PrismaUpcomingRoomBookings } from './infrastructure/prisma-upcoming-room-bookings';

// The room catalog of the building. As in the IAM module, the application classes know
// nothing about Nest and are built here by hand. TenantDatabase is the unit of work
// that keeps a room locked while a command decides what to do with it.
@Module({
  controllers: [RoomsController],
  providers: [
    { provide: SystemClock, useFactory: () => new SystemClock() },
    { provide: UuidV7Generator, useFactory: () => new UuidV7Generator() },
    {
      provide: PrismaRoomRepository,
      useFactory: (database: TenantDatabase) => new PrismaRoomRepository(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaRoomCatalog,
      useFactory: (database: TenantDatabase) => new PrismaRoomCatalog(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaUpcomingRoomBookings,
      useFactory: (database: TenantDatabase) => new PrismaUpcomingRoomBookings(database),
      inject: [TenantDatabase],
    },
    {
      provide: CreateRoomHandler,
      useFactory: (
        database: TenantDatabase,
        rooms: PrismaRoomRepository,
        clock: SystemClock,
        ids: UuidV7Generator,
      ) => new CreateRoomHandler(database, rooms, clock, ids),
      inject: [TenantDatabase, PrismaRoomRepository, SystemClock, UuidV7Generator],
    },
    {
      provide: UpdateRoomHandler,
      useFactory: (
        database: TenantDatabase,
        rooms: PrismaRoomRepository,
        bookings: PrismaUpcomingRoomBookings,
        clock: SystemClock,
      ) => new UpdateRoomHandler(database, rooms, bookings, clock),
      inject: [TenantDatabase, PrismaRoomRepository, PrismaUpcomingRoomBookings, SystemClock],
    },
    {
      provide: DeactivateRoomHandler,
      useFactory: (
        database: TenantDatabase,
        rooms: PrismaRoomRepository,
        bookings: PrismaUpcomingRoomBookings,
        clock: SystemClock,
      ) => new DeactivateRoomHandler(database, rooms, bookings, clock),
      inject: [TenantDatabase, PrismaRoomRepository, PrismaUpcomingRoomBookings, SystemClock],
    },
    {
      provide: ActivateRoomHandler,
      useFactory: (database: TenantDatabase, rooms: PrismaRoomRepository, clock: SystemClock) =>
        new ActivateRoomHandler(database, rooms, clock),
      inject: [TenantDatabase, PrismaRoomRepository, SystemClock],
    },
    {
      provide: ListRoomsHandler,
      useFactory: (rooms: PrismaRoomCatalog) => new ListRoomsHandler(rooms),
      inject: [PrismaRoomCatalog],
    },
    {
      provide: GetRoomHandler,
      useFactory: (rooms: PrismaRoomCatalog) => new GetRoomHandler(rooms),
      inject: [PrismaRoomCatalog],
    },
  ],
})
export class RoomModule {}
