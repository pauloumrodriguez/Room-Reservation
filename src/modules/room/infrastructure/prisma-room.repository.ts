import {
  violatedCheckConstraint,
  violatedUniqueIndex,
} from '../../../shared/infrastructure/database/postgres-error-code';
import type {
  TenantDatabase,
  TenantTransaction,
} from '../../../shared/infrastructure/database/tenant-database';
import { InvalidRoomCapacityError } from '../domain/errors/invalid-room-capacity.error';
import { InvalidRoomNameError } from '../domain/errors/invalid-room-name.error';
import { RoomNameAlreadyInUseError } from '../domain/errors/room-name-already-in-use.error';
import { Room, type RoomState } from '../domain/room';
import type { RoomRepository } from '../domain/room.repository';

// The unique index on lower(name) decides name conflicts, inactive rooms included,
// so two simultaneous requests with the same name cannot both get through.
const NAME_INDEX = 'rooms_name_uq';

// The CHECK constraints keep the same rules as RoomName and RoomCapacity. One of them
// failing means a value skipped the domain: it answers as the rule it breaks.
const ERROR_BY_CHECK: Readonly<Record<string, () => Error>> = {
  rooms_name_ck: () => new InvalidRoomNameError(),
  rooms_capacity_ck: () => new InvalidRoomCapacityError(),
};
const CHECKS = Object.keys(ERROR_BY_CHECK);

export class PrismaRoomRepository implements RoomRepository {
  constructor(private readonly database: TenantDatabase) {}

  async add(room: Room): Promise<void> {
    await this.write((tx) => tx.room.create({ data: room.toState() }));
  }

  async save(room: Room): Promise<void> {
    const { name, capacity, isActive, updatedAt } = room.toState();

    await this.write((tx) =>
      tx.room.update({ where: { id: room.id }, data: { name, capacity, isActive, updatedAt } }),
    );
  }

  // Prisma has no way to lock a row, so this read is plain SQL. The lock holds until
  // the transaction of the unit of work ends.
  async findByIdForUpdate(roomId: string): Promise<Room | undefined> {
    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<RoomState[]>`
        SELECT id, name, capacity, is_active AS "isActive",
               created_at AS "createdAt", updated_at AS "updatedAt"
        FROM rooms
        WHERE id = ${roomId}::uuid
        FOR UPDATE`,
    );
    const row = rows[0];

    return row === undefined ? undefined : Room.restore(row);
  }

  private async write(work: (tx: TenantTransaction) => Promise<unknown>): Promise<void> {
    try {
      await this.database.transaction(work);
    } catch (error) {
      if (violatedUniqueIndex(error) === NAME_INDEX) {
        throw new RoomNameAlreadyInUseError();
      }

      const check = ERROR_BY_CHECK[violatedCheckConstraint(error, CHECKS) ?? ''];

      if (check !== undefined) {
        throw check();
      }

      throw error;
    }
  }
}
