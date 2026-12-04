import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import { ApiProblems } from '../../../../shared/infrastructure/http/openapi/api-problems.decorator';
import type { DayAvailability } from '../../application/queries/day-availability';
import { ListRoomAvailabilityHandler } from '../../application/queries/list-room-availability.handler';
import { ListRoomAvailabilityQuery } from '../../application/queries/list-room-availability.query';
import type { LocalDate } from '../../domain/building-time';
import { DayAvailabilityResponse } from './booking.responses';
import { IsLocalDate, ToLocalDate } from './local-date-query';

class AvailabilityParams {
  @ApiProperty({
    type: 'string',
    format: 'date',
    description: 'The day, in the building time zone.',
    example: '2026-12-01',
  })
  @IsLocalDate()
  @ToLocalDate()
  date!: LocalDate;

  @ApiPropertyOptional({ format: 'uuid', description: 'Without it, every active room.' })
  @IsOptional()
  @IsUUID()
  roomId?: string;
}

// Open to every authenticated user. Which bookings show their details is decided by
// the query, from the caller in the access token.
@ApiTags('Availability')
@ApiBearerAuth('bearer')
@Controller('availability')
export class AvailabilityController {
  constructor(
    @Inject(ListRoomAvailabilityHandler)
    private readonly listRoomAvailability: ListRoomAvailabilityHandler,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Read the occupancy of the rooms on one day; other companies show no details',
  })
  @ApiOkResponse({ type: DayAvailabilityResponse })
  @ApiProblems(400, 401, 404)
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: AvailabilityParams,
  ): Promise<DayAvailability> {
    return await this.listRoomAvailability.execute(
      new ListRoomAvailabilityQuery({ actor, date: query.date, roomId: query.roomId }),
    );
  }
}
