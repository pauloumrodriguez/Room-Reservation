// At least one of name and capacity comes in; the request DTO makes sure of it.
export interface UpdateRoomData {
  roomId: string;
  name?: string;
  capacity?: number;
}

export class UpdateRoomCommand {
  constructor(readonly data: UpdateRoomData) {}
}
