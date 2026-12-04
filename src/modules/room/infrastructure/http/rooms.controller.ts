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
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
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
import { ApiProblems } from '../../../../shared/infrastructure/http/openapi/api-problems.decorator';
import { LOCATION_HEADER } from '../../../../shared/infrastructure/http/openapi/response-headers';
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
import { RoomListResponse, RoomResponse } from './room.responses';

const MAX_CAPACITY = 100;

class CreateRoomBody {
  @ApiProperty({ minLength: 2, maxLength: 60, example: 'Ipe Room' })
  @MaxLength(60)
  @MinLength(2)
  @IsString()
  @Trim()
  name!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAX_CAPACITY, example: 8 })
  @Max(MAX_CAPACITY)
  @Min(1)
  @IsInt()
  capacity!: number;
}

// Both fields may be left out, but neither may be null.
const isPresent = (_body: object, value: unknown): boolean => value !== undefined;

class UpdateRoomBody {
  @ApiPropertyOptional({ minLength: 2, maxLength: 60, example: 'Ipe Room' })
  @MaxLength(60)
  @MinLength(2)
  @IsString()
  @Trim()
  @ValidateIf(isPresent)
  name?: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: MAX_CAPACITY, example: 8 })
  @Max(MAX_CAPACITY)
  @Min(1)
  @IsInt()
  @ValidateIf(isPresent)
  capacity?: number;
}

class ListRoomsParams {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: MAX_CAPACITY })
  @IsOptional()
  @Max(MAX_CAPACITY)
  @Min(1)
  @IsInt()
  @ToInteger()
  minCapacity?: number;

  @ApiPropertyOptional({ description: 'Only the building admin sees inactive rooms.' })
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  includeInactive?: boolean;
}

// @Roles() decides which roles reach each route. Which rooms each role may see is a
// rule of the domain, applied by the queries. The commands answer nothing but the
// status: POST and PATCH read the room back through the same query as GET.
@ApiTags('Rooms')
@ApiBearerAuth('bearer')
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
  @ApiOperation({ summary: 'Register a meeting room' })
  @ApiCreatedResponse({ type: RoomResponse, headers: LOCATION_HEADER })
  @ApiProblems(400, 401, 403, 409)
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
  @ApiOperation({ summary: 'List the rooms, sorted by name' })
  @ApiOkResponse({ type: RoomListResponse })
  @ApiProblems(400, 401)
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
  @ApiOperation({ summary: 'Read a room' })
  @ApiOkResponse({ type: RoomResponse })
  @ApiProblems(400, 401, 404)
  async get(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('roomId') roomId: string,
  ): Promise<RoomView> {
    return await this.getRoom.execute(new GetRoomQuery({ actor, roomId }));
  }

  @Patch(':roomId')
  @Roles('BUILDING_ADMIN')
  @ApiOperation({ summary: 'Rename a room or change its capacity' })
  @ApiOkResponse({ type: RoomResponse })
  @ApiProblems(400, 401, 403, 404, 409)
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
  @ApiOperation({ summary: 'Take a room out of use; it must have no future bookings' })
  @ApiNoContentResponse({ description: 'The room is inactive, or already was.' })
  @ApiProblems(400, 401, 403, 404, 409)
  async deactivate(@UuidParam('roomId') roomId: string): Promise<void> {
    await this.deactivateRoom.execute(new DeactivateRoomCommand({ roomId }));
  }

  @Post(':roomId/activate')
  @Roles('BUILDING_ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Put a room back in use' })
  @ApiNoContentResponse({ description: 'The room is active, or already was.' })
  @ApiProblems(400, 401, 403, 404)
  async activate(@UuidParam('roomId') roomId: string): Promise<void> {
    await this.activateRoom.execute(new ActivateRoomCommand({ roomId }));
  }
}
