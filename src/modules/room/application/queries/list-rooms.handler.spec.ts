import type { Actor } from '../../../../shared/domain/actor';
import type { RoomCatalog, RoomFilter, RoomView } from '../ports/room-catalog';
import { ListRoomsHandler } from './list-rooms.handler';
import { ListRoomsQuery } from './list-rooms.query';

const IPE: RoomView = { id: 'ipe', name: 'Ipe Room', capacity: 8, isActive: true };

const buildingAdmin: Actor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };
const employee: Actor = { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' };

function setup() {
  const filters: RoomFilter[] = [];
  const catalog: RoomCatalog = {
    findById: () => Promise.reject(new Error('not used')),
    list: (filter) => {
      filters.push(filter);

      return Promise.resolve([IPE]);
    },
  };

  return { filters, handler: new ListRoomsHandler(catalog) };
}

describe('ListRoomsHandler', () => {
  it('lists the rooms of the catalog', async () => {
    const { handler } = setup();

    await expect(handler.execute(new ListRoomsQuery({ actor: employee }))).resolves.toEqual([IPE]);
  });

  it('lists only active rooms by default', async () => {
    const { filters, handler } = setup();

    await handler.execute(new ListRoomsQuery({ actor: buildingAdmin }));

    expect(filters).toEqual([{ includeInactive: false }]);
  });

  it('passes on the minimum capacity', async () => {
    const { filters, handler } = setup();

    await handler.execute(new ListRoomsQuery({ actor: employee, minCapacity: 6 }));

    expect(filters).toEqual([{ minCapacity: 6, includeInactive: false }]);
  });

  it('includes inactive rooms when the building admin asks', async () => {
    const { filters, handler } = setup();

    await handler.execute(new ListRoomsQuery({ actor: buildingAdmin, includeInactive: true }));

    expect(filters).toEqual([{ includeInactive: true }]);
  });

  it('ignores the request for inactive rooms from anyone else', async () => {
    const { filters, handler } = setup();

    await handler.execute(new ListRoomsQuery({ actor: employee, includeInactive: true }));

    expect(filters).toEqual([{ includeInactive: false }]);
  });
});
