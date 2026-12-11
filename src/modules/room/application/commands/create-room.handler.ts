import type { Clock } from '../../../../shared/application/clock';
import type { IdGenerator } from '../../../../shared/application/id-generator';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import { Room } from '../../domain/room';
import type { RoomRepository } from '../../domain/room.repository';
import type { CreateRoomCommand } from './create-room.command';

// Only the building admin gets here: the roles guard and the RLS policy both check it.
// A single write still runs inside a unit of work, as every command does: that is what
// holds the caller active until the room is saved.
export class CreateRoomHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly rooms: RoomRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: CreateRoomCommand): Promise<string> {
    // The rules of the fields need no database: a broken field is refused before the
    // unit of work starts.
    const room = Room.create({
      id: this.ids.generate(),
      name: command.data.name,
      capacity: command.data.capacity,
      now: this.clock.now(),
    });

    await this.unitOfWork.run(() => this.rooms.add(room));

    return room.id;
  }
}
