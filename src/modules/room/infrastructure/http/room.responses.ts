import { ApiProperty, ApiSchema } from '@nestjs/swagger';

import type { RoomView } from '../../application/ports/room-catalog';

// The responses of the room routes, for the OpenAPI document. They implement the view
// the application answers with, so the compiler catches a field that drifts.

@ApiSchema({ name: 'Room' })
export class RoomResponse implements RoomView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ipe Room' })
  name!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100, example: 8 })
  capacity!: number;

  @ApiProperty()
  isActive!: boolean;
}

// A floor has few rooms, so the list has no pages: the envelope has no nextCursor.
@ApiSchema({ name: 'RoomList' })
export class RoomListResponse {
  @ApiProperty({ type: [RoomResponse], description: 'Sorted by name.' })
  data!: RoomResponse[];
}
