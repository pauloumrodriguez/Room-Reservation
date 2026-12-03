import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import type { BookingActor } from '../../domain/booking-actor';
import type { AvailabilityReader, GridRoom, OccupiedInterval } from '../ports/availability-reader';
import { ListRoomAvailabilityHandler } from './list-room-availability.handler';
import { ListRoomAvailabilityQuery } from './list-room-availability.query';

const IPE: GridRoom = { id: 'ipe', name: 'Ipe Room', capacity: 8, isActive: true };
const JATOBA: GridRoom = { id: 'jatoba', name: 'Jatoba Room', capacity: 4, isActive: true };
const CLOSED: GridRoom = { id: 'closed', name: 'Closed Room', capacity: 6, isActive: false };

const employee: BookingActor = { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' };
const buildingAdmin: BookingActor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };

const DATE = { year: 2026, month: 12, day: 1 };

const ownBooking: OccupiedInterval = {
  roomId: 'ipe',
  startTime: new Date('2026-12-01T14:00:00Z'),
  endTime: new Date('2026-12-01T15:30:00Z'),
  booking: {
    id: 'booking-1',
    title: 'Sprint planning',
    organizer: { id: 'ana', name: 'Ana Souza' },
    guestCount: 4,
  },
};
const otherCompanyBooking: OccupiedInterval = {
  roomId: 'ipe',
  startTime: new Date('2026-12-01T12:00:00Z'),
  endTime: new Date('2026-12-01T13:00:00Z'),
  booking: null,
};

interface OccupancyQuestion {
  roomIds: readonly string[];
  from: Date;
  to: Date;
  detailsCompanyId: string | null;
}

function setup(occupancy: OccupiedInterval[] = [otherCompanyBooking, ownBooking]) {
  const questions: OccupancyQuestion[] = [];
  const reader: AvailabilityReader = {
    findRoom: (roomId) => Promise.resolve([IPE, JATOBA, CLOSED].find((room) => room.id === roomId)),
    listActiveRooms: () => Promise.resolve([IPE, JATOBA]),
    findOccupancy: (roomIds, from, to, detailsCompanyId) => {
      questions.push({ roomIds, from, to, detailsCompanyId });

      return Promise.resolve(occupancy.filter((interval) => roomIds.includes(interval.roomId)));
    },
  };

  return { questions, handler: new ListRoomAvailabilityHandler(reader) };
}

describe('ListRoomAvailabilityHandler', () => {
  it('builds the grid of every active room for the day', async () => {
    const { handler } = setup();

    const grid = await handler.execute(
      new ListRoomAvailabilityQuery({ actor: employee, date: DATE }),
    );

    expect(grid).toEqual({
      date: '2026-12-01',
      timezone: 'America/Sao_Paulo',
      businessHours: { opensAt: '08:00', closesAt: '23:00' },
      slotMinutes: 15,
      rooms: [
        {
          roomId: 'ipe',
          name: 'Ipe Room',
          capacity: 8,
          occupied: [
            {
              startTime: otherCompanyBooking.startTime,
              endTime: otherCompanyBooking.endTime,
              availability: 'OCCUPIED',
              booking: null,
            },
            {
              startTime: ownBooking.startTime,
              endTime: ownBooking.endTime,
              availability: 'OCCUPIED',
              booking: ownBooking.booking,
            },
          ],
        },
        { roomId: 'jatoba', name: 'Jatoba Room', capacity: 4, occupied: [] },
      ],
    });
  });

  it('reads the occupancy of the local day, with the details of the user company only', async () => {
    const { questions, handler } = setup();

    await handler.execute(new ListRoomAvailabilityQuery({ actor: employee, date: DATE }));

    expect(questions).toEqual([
      {
        roomIds: ['ipe', 'jatoba'],
        from: new Date('2026-12-01T03:00:00Z'),
        to: new Date('2026-12-02T03:00:00Z'),
        detailsCompanyId: 'acme',
      },
    ]);
  });

  it('asks the building admin occupancy with no details at all', async () => {
    const { questions, handler } = setup();

    await handler.execute(new ListRoomAvailabilityQuery({ actor: buildingAdmin, date: DATE }));

    expect(questions.map((question) => question.detailsCompanyId)).toEqual([null]);
  });

  it('builds the grid of a single room when asked', async () => {
    const { questions, handler } = setup();

    const grid = await handler.execute(
      new ListRoomAvailabilityQuery({ actor: employee, date: DATE, roomId: 'jatoba' }),
    );

    expect(grid.rooms).toEqual([
      { roomId: 'jatoba', name: 'Jatoba Room', capacity: 4, occupied: [] },
    ]);
    expect(questions.map((question) => question.roomIds)).toEqual([['jatoba']]);
  });

  it('shows the building admin the grid of an inactive room', async () => {
    const { handler } = setup();

    const grid = await handler.execute(
      new ListRoomAvailabilityQuery({ actor: buildingAdmin, date: DATE, roomId: 'closed' }),
    );

    expect(grid.rooms.map((room) => room.roomId)).toEqual(['closed']);
  });

  it('answers anyone else as if an inactive room did not exist', async () => {
    const { handler } = setup();

    await expect(
      handler.execute(
        new ListRoomAvailabilityQuery({ actor: employee, date: DATE, roomId: 'closed' }),
      ),
    ).rejects.toBeInstanceOf(RoomNotFoundError);
  });

  it('rejects a room that does not exist', async () => {
    const { handler } = setup();

    await expect(
      handler.execute(
        new ListRoomAvailabilityQuery({ actor: buildingAdmin, date: DATE, roomId: 'missing' }),
      ),
    ).rejects.toBeInstanceOf(RoomNotFoundError);
  });
});
