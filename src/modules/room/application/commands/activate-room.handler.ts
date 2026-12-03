import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import type { RoomRepository } from '../../domain/room.repository';
import { lockRoom } from '../lock-room';
import type { ActivateRoomCommand } from './activate-room.command';

// Takes the same lock as the other room changes, so it never runs in the middle of
// a deactivation. A room that is already active is left as it is.
export class ActivateRoomHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly rooms: RoomRepository,
    private readonly clock: Clock,
  ) {}

  async execute(command: ActivateRoomCommand): Promise<void> {
    const { roomId } = command.data;

    await this.unitOfWork.run(async () => {
      const room = await lockRoom(this.rooms, roomId);

      if (room.activate(this.clock.now())) {
        await this.rooms.save(room);
      }
    });
  }
}
