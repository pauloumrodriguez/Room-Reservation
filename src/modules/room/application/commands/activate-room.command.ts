export interface ActivateRoomData {
  roomId: string;
}

export class ActivateRoomCommand {
  constructor(readonly data: ActivateRoomData) {}
}
