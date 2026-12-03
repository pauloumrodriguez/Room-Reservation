import type { Actor } from '../../../../shared/domain/actor';
import { RoomNotFoundError } from '../../domain/errors/room-not-found.error';
import type { RoomCatalog, RoomView } from '../ports/room-catalog';
import { GetRoomHandler } from './get-room.handler';
import { GetRoomQuery } from './get-room.query';

const IPE: RoomView = { id: 'ipe', name: 'Ipe Room', capacity: 8, isActive: true };
const JATOBA: RoomView = { id: 'jatoba', name: 'Jatoba Room', capacity: 6, isActive: false };

const buildingAdmin: Actor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };
const employee: Actor = { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' };

const catalog: RoomCatalog = {
  findById: (roomId) => Promise.resolve([IPE, JATOBA].find((room) => room.id === roomId)),
  list: () => Promise.reject(new Error('not used')),
};

describe('GetRoomHandler', () => {
  const handler = new GetRoomHandler(catalog);

  it('shows an active room to anyone', async () => {
    await expect(
      handler.execute(new GetRoomQuery({ actor: employee, roomId: 'ipe' })),
    ).resolves.toEqual(IPE);
  });

  it('shows an inactive room to the building admin', async () => {
    await expect(
      handler.execute(new GetRoomQuery({ actor: buildingAdmin, roomId: 'jatoba' })),
    ).resolves.toEqual(JATOBA);
  });

  it('answers anyone else as if an inactive room did not exist', async () => {
    await expect(
      handler.execute(new GetRoomQuery({ actor: employee, roomId: 'jatoba' })),
    ).rejects.toBeInstanceOf(RoomNotFoundError);
  });

  it('rejects a room that does not exist', async () => {
    await expect(
      handler.execute(new GetRoomQuery({ actor: buildingAdmin, roomId: 'missing' })),
    ).rejects.toBeInstanceOf(RoomNotFoundError);
  });
});
