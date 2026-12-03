import type { Clock } from '../../../../shared/application/clock';
import type { IdGenerator } from '../../../../shared/application/id-generator';
import { Room } from '../../domain/room';
import type { RoomRepository } from '../../domain/room.repository';
import type { CreateRoomCommand } from './create-room.command';

// Only the building admin gets here: the roles guard and the RLS policy both check it.
export class CreateRoomHandler {
  constructor(
    private readonly rooms: RoomRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: CreateRoomCommand): Promise<string> {
    const room = Room.create({
      id: this.ids.generate(),
      name: command.data.name,
      capacity: command.data.capacity,
      now: this.clock.now(),
    });

    await this.rooms.add(room);

    return room.id;
  }
}
