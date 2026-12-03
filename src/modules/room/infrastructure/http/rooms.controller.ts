import type { ServerResponse } from 'node:http';

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { API_PREFIX } from '../../../../configure-app';
import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import { RequestValidationError } from '../../../../shared/infrastructure/http/request-validation.error';
import { Roles } from '../../../../shared/infrastructure/http/roles.decorator';
import { ToBoolean, ToInteger, Trim } from '../../../../shared/infrastructure/http/transforms';
import { UuidParam } from '../../../../shared/infrastructure/http/uuid-param.decorator';
import { ActivateRoomCommand } from '../../application/commands/activate-room.command';
import { ActivateRoomHandler } from '../../application/commands/activate-room.handler';
import { CreateRoomCommand } from '../../application/commands/create-room.command';
import { CreateRoomHandler } from '../../application/commands/create-room.handler';
import { DeactivateRoomCommand } from '../../application/commands/deactivate-room.command';
import { DeactivateRoomHandler } from '../../application/commands/deactivate-room.handler';
import { UpdateRoomCommand } from '../../application/commands/update-room.command';
import { UpdateRoomHandler } from '../../application/commands/update-room.handler';
import type { RoomView } from '../../application/ports/room-catalog';
import { GetRoomHandler } from '../../application/queries/get-room.handler';
import { GetRoomQuery } from '../../application/queries/get-room.query';
import { ListRoomsHandler } from '../../application/queries/list-rooms.handler';
import { ListRoomsQuery } from '../../application/queries/list-rooms.query';

const MAX_CAPACITY = 100;

class CreateRoomBody {
  @MaxLength(60)
  @MinLength(2)
  @IsString()
  @Trim()
  name!: string;

  @Max(MAX_CAPACITY)
  @Min(1)
  @IsInt()
  capacity!: number;
}

// Both fields may be left out, but neither may be null.
const isPresent = (_body: object, value: unknown): boolean => value !== undefined;

class UpdateRoomBody {
  @MaxLength(60)
  @MinLength(2)
  @IsString()
  @Trim()
  @ValidateIf(isPresent)
  name?: string;

  @Max(MAX_CAPACITY)
  @Min(1)
  @IsInt()
  @ValidateIf(isPresent)
  capacity?: number;
}

class ListRoomsParams {
  @IsOptional()
  @Max(MAX_CAPACITY)
  @Min(1)
  @IsInt()
  @ToInteger()
  minCapacity?: number;

  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  includeInactive?: boolean;
}

// @Roles() decides which roles reach each route. Which rooms each role may see is a
// rule of the domain, applied by the queries. The commands answer nothing but the
// status: POST and PATCH read the room back through the same query as GET.
@Controller('rooms')
export class RoomsController {
  constructor(
    @Inject(CreateRoomHandler) private readonly createRoom: CreateRoomHandler,
    @Inject(UpdateRoomHandler) private readonly updateRoom: UpdateRoomHandler,
    @Inject(DeactivateRoomHandler) private readonly deactivateRoom: DeactivateRoomHandler,
    @Inject(ActivateRoomHandler) private readonly activateRoom: ActivateRoomHandler,
    @Inject(ListRoomsHandler) private readonly listRooms: ListRoomsHandler,
    @Inject(GetRoomHandler) private readonly getRoom: GetRoomHandler,
  ) {}

  @Post()
  @Roles('BUILDING_ADMIN')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateRoomBody,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<RoomView> {
    const roomId = await this.createRoom.execute(
      new CreateRoomCommand({ name: body.name, capacity: body.capacity }),
    );

    response.setHeader('Location', `/${API_PREFIX}/rooms/${roomId}`);

    return await this.getRoom.execute(new GetRoomQuery({ actor, roomId }));
  }

  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListRoomsParams,
  ): Promise<{ data: RoomView[] }> {
    const rooms = await this.listRooms.execute(
      new ListRoomsQuery({
        actor,
        minCapacity: query.minCapacity,
        includeInactive: query.includeInactive,
      }),
    );

    return { data: rooms };
  }

  @Get(':roomId')
  async get(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('roomId') roomId: string,
  ): Promise<RoomView> {
    return await this.getRoom.execute(new GetRoomQuery({ actor, roomId }));
  }

  @Patch(':roomId')
  @Roles('BUILDING_ADMIN')
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('roomId') roomId: string,
    @Body() body: UpdateRoomBody,
  ): Promise<RoomView> {
    if (body.name === undefined && body.capacity === undefined) {
      throw new RequestValidationError([
        { code: 'EMPTY_BODY', message: 'The body must have a name, a capacity or both.' },
      ]);
    }

    await this.updateRoom.execute(
      new UpdateRoomCommand({ roomId, name: body.name, capacity: body.capacity }),
    );

    return await this.getRoom.execute(new GetRoomQuery({ actor, roomId }));
  }

  @Post(':roomId/deactivate')
  @Roles('BUILDING_ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deactivate(@UuidParam('roomId') roomId: string): Promise<void> {
    await this.deactivateRoom.execute(new DeactivateRoomCommand({ roomId }));
  }

  @Post(':roomId/activate')
  @Roles('BUILDING_ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  async activate(@UuidParam('roomId') roomId: string): Promise<void> {
    await this.activateRoom.execute(new ActivateRoomCommand({ roomId }));
  }
}
