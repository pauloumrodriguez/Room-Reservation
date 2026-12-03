export interface CreateRoomData {
  name: string;
  capacity: number;
}

export class CreateRoomCommand {
  constructor(readonly data: CreateRoomData) {}
}
