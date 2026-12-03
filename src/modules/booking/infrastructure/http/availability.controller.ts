import { Controller, Get, Inject, Query } from '@nestjs/common';
import { IsOptional, IsUUID } from 'class-validator';

import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import type { DayAvailability } from '../../application/queries/day-availability';
import { ListRoomAvailabilityHandler } from '../../application/queries/list-room-availability.handler';
import { ListRoomAvailabilityQuery } from '../../application/queries/list-room-availability.query';
import type { LocalDate } from '../../domain/building-time';
import { IsLocalDate, ToLocalDate } from './local-date-query';

class AvailabilityParams {
  @IsLocalDate()
  @ToLocalDate()
  date!: LocalDate;

  @IsOptional()
  @IsUUID()
  roomId?: string;
}

// Open to every authenticated user. Which bookings show their details is decided by
// the query, from the caller in the access token.
@Controller('availability')
export class AvailabilityController {
  constructor(
    @Inject(ListRoomAvailabilityHandler)
    private readonly listRoomAvailability: ListRoomAvailabilityHandler,
  ) {}

  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: AvailabilityParams,
  ): Promise<DayAvailability> {
    return await this.listRoomAvailability.execute(
      new ListRoomAvailabilityQuery({ actor, date: query.date, roomId: query.roomId }),
    );
  }
}
