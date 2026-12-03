import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import { canSeeRoom } from '../../../room/domain/room-visibility';
import type { BookingActor } from '../../domain/booking-actor';
import { BUILDING_TIME_ZONE, formatLocalDate, localDayBounds } from '../../domain/building-time';
import {
  CLOSING_MINUTE,
  formatMinuteOfDay,
  OPENING_MINUTE,
  SLOT_MINUTES,
} from '../../domain/business-hours';
import { detailsCompanyFor } from '../../domain/occupancy-privacy';
import type { AvailabilityReader, GridRoom, OccupiedInterval } from '../ports/availability-reader';
import type { DayAvailability, OccupiedSlot } from './day-availability';
import type { ListRoomAvailabilityQuery } from './list-room-availability.query';

// The grid of every active room, or of the one room asked for. Which bookings show
// their details is decided by detailsCompanyFor; the reader only applies it.
export class ListRoomAvailabilityHandler {
  constructor(private readonly reader: AvailabilityReader) {}

  async execute(query: ListRoomAvailabilityQuery): Promise<DayAvailability> {
    const { actor, date, roomId } = query.data;
    const rooms =
      roomId === undefined
        ? await this.reader.listActiveRooms()
        : [await this.visibleRoom(roomId, actor)];

    const { start, end } = localDayBounds(date);
    const occupancy = await this.reader.findOccupancy(
      rooms.map((room) => room.id),
      start,
      end,
      detailsCompanyFor(actor),
    );

    return {
      date: formatLocalDate(date),
      timezone: BUILDING_TIME_ZONE,
      businessHours: {
        opensAt: formatMinuteOfDay(OPENING_MINUTE),
        closesAt: formatMinuteOfDay(CLOSING_MINUTE),
      },
      slotMinutes: SLOT_MINUTES,
      rooms: rooms.map((room) => ({
        roomId: room.id,
        name: room.name,
        capacity: room.capacity,
        occupied: occupancy.filter((interval) => interval.roomId === room.id).map(toSlot),
      })),
    };
  }

  private async visibleRoom(roomId: string, actor: BookingActor): Promise<GridRoom> {
    const room = await this.reader.findRoom(roomId);

    // A room the user may not see answers exactly like one that does not exist.
    if (room === undefined || !canSeeRoom(room, actor.role)) {
      throw new RoomNotFoundError();
    }

    return room;
  }
}

function toSlot(interval: OccupiedInterval): OccupiedSlot {
  return {
    startTime: interval.startTime,
    endTime: interval.endTime,
    availability: 'OCCUPIED',
    booking: interval.booking,
  };
}
