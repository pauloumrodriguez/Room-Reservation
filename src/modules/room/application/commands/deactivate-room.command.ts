export interface DeactivateRoomData {
  roomId: string;
}

export class DeactivateRoomCommand {
  constructor(readonly data: DeactivateRoomData) {}
}
