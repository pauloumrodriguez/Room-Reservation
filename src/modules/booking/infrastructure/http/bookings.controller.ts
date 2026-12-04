import type { ServerResponse } from 'node:http';

import {
  Body,
  Controller,
  Get,
  Headers,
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
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  isUUID,
  ValidateIf,
} from 'class-validator';

import { API_PREFIX } from '../../../../configure-app';
import type { PageResponse } from '../../../../shared/infrastructure/http/page-query';
import {
  PageQuery,
  toPageRequest,
  toPageResponse,
} from '../../../../shared/infrastructure/http/page-query';
import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import {
  entityTagOf,
  expectedVersionFrom,
} from '../../../../shared/infrastructure/http/entity-tag';
import { IsInstant, ToInstant } from '../../../../shared/infrastructure/http/instant';
import { ApiPageResponse } from '../../../../shared/infrastructure/http/openapi/api-page-response.decorator';
import { ApiProblems } from '../../../../shared/infrastructure/http/openapi/api-problems.decorator';
import {
  ETAG_HEADER,
  LOCATION_HEADER,
} from '../../../../shared/infrastructure/http/openapi/response-headers';
import {
  type FieldError,
  RequestValidationError,
} from '../../../../shared/infrastructure/http/request-validation.error';
import { Roles } from '../../../../shared/infrastructure/http/roles.decorator';
import { UuidParam } from '../../../../shared/infrastructure/http/uuid-param.decorator';
import { ForbiddenActionError } from '../../../iam/domain/errors/forbidden-action.error';
import { CancelBookingCommand } from '../../application/commands/cancel-booking.command';
import { CancelBookingHandler } from '../../application/commands/cancel-booking.handler';
import { CreateBookingCommand } from '../../application/commands/create-booking.command';
import { CreateBookingHandler } from '../../application/commands/create-booking.handler';
import { UpdateBookingCommand } from '../../application/commands/update-booking.command';
import { UpdateBookingHandler } from '../../application/commands/update-booking.handler';
import type { BookingView } from '../../application/ports/booking-view-reader';
import { GetBookingHandler } from '../../application/queries/get-booking.handler';
import { GetBookingQuery } from '../../application/queries/get-booking.query';
import { GetCompanyBookingsHandler } from '../../application/queries/get-company-bookings.handler';
import { GetCompanyBookingsQuery } from '../../application/queries/get-company-bookings.query';
import type { BookingStatus } from '../../domain/booking';
import type { OrganizerSnapshot } from '../../domain/booking-snapshots';
import type { LocalDate } from '../../domain/building-time';
import { BookingResponse } from './booking.responses';
import { IsLocalDate, ToLocalDate } from './local-date-query';

// A booking never has more people than the largest room (100). Longer lists are
// refused here; the capacity of the chosen room is a rule of the domain (422).
const MAX_GUESTS = 100;
// GET /bookings covers at most 31 days, from and to included.
const MAX_PERIOD_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

const IF_MATCH = ApiHeader({
  name: 'If-Match',
  required: true,
  description: 'The ETag of the booking as last read, such as "3".',
});

class CreateBookingBody {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  roomId!: string;

  // 3 to 100 characters after the trim is a rule of the domain: INVALID_BOOKING_TITLE.
  @ApiProperty({ description: '3 to 100 characters after trim.', example: 'Sprint planning' })
  @IsString()
  title!: string;

  @ApiProperty({ type: 'string', format: 'date-time', example: '2026-12-01T11:00:00-03:00' })
  @IsInstant()
  @ToInstant()
  startTime!: Date;

  @ApiProperty({ type: 'string', format: 'date-time', example: '2026-12-01T12:30:00-03:00' })
  @IsInstant()
  @ToInstant()
  endTime!: Date;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: MAX_GUESTS,
    default: [],
    description: 'Coworkers of the same company. The organizer is the caller.',
  })
  @IsOptional()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(MAX_GUESTS)
  @IsArray()
  guestIds?: string[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowGuestsToEdit?: boolean;
}

// Every field may be left out, but none may be null.
const isPresent = (_body: object, value: unknown): boolean => value !== undefined;

class UpdateBookingBody {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsUUID()
  @ValidateIf(isPresent)
  roomId?: string;

  @ApiPropertyOptional({ description: '3 to 100 characters after trim.' })
  @IsString()
  @ValidateIf(isPresent)
  title?: string;

  @ApiPropertyOptional({
    ...{ type: 'string', format: 'date-time', example: '2026-12-01T15:00:00-03:00' },
    description: 'Sent together with endTime.',
  })
  @IsInstant()
  @ToInstant()
  @ValidateIf(isPresent)
  startTime?: Date;

  @ApiPropertyOptional({
    ...{ type: 'string', format: 'date-time', example: '2026-12-01T16:00:00-03:00' },
    description: 'Sent together with startTime.',
  })
  @IsInstant()
  @ToInstant()
  @ValidateIf(isPresent)
  endTime?: Date;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: MAX_GUESTS,
    description: 'Replaces the whole list.',
  })
  @IsUUID('all', { each: true })
  @ArrayMaxSize(MAX_GUESTS)
  @IsArray()
  @ValidateIf(isPresent)
  guestIds?: string[];

  @ApiPropertyOptional({ description: 'Only the organizer and the company admin may change it.' })
  @IsBoolean()
  @ValidateIf(isPresent)
  allowGuestsToEdit?: boolean;
}

class ListBookingsParams extends PageQuery {
  @ApiProperty({
    type: 'string',
    format: 'date',
    description: 'First day, in the building time zone.',
    example: '2026-12-01',
  })
  @IsLocalDate()
  @ToLocalDate()
  from!: LocalDate;

  @ApiProperty({
    type: 'string',
    format: 'date',
    description: `Last day, included. At most ${String(MAX_PERIOD_DAYS)} days after from.`,
    example: '2026-12-31',
  })
  @IsLocalDate()
  @ToLocalDate()
  to!: LocalDate;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  roomId?: string;

  @ApiPropertyOptional({
    enum: ['me'],
    description: 'Only the bookings the caller organizes or is a guest of.',
  })
  @IsOptional()
  @IsIn(['me'])
  participant?: 'me';

  @ApiPropertyOptional({ enum: ['CONFIRMED', 'CANCELLED', 'ALL'], default: 'CONFIRMED' })
  @IsOptional()
  @IsIn(['CONFIRMED', 'CANCELLED', 'ALL'])
  status?: BookingStatus | 'ALL';
}

// The building admin never reaches these routes (@Roles). Who may edit or cancel a
// given booking depends on the booking, so the aggregate decides it, not the guard.
// The commands answer nothing but an id or nothing at all: every route reads the
// booking back through GetBookingQuery, and its version goes out as the ETag.
@ApiTags('Bookings')
@ApiBearerAuth('bearer')
@Controller('bookings')
@Roles('COMPANY_ADMIN', 'EMPLOYEE')
export class BookingsController {
  constructor(
    @Inject(CreateBookingHandler) private readonly createBooking: CreateBookingHandler,
    @Inject(UpdateBookingHandler) private readonly updateBooking: UpdateBookingHandler,
    @Inject(CancelBookingHandler) private readonly cancelBooking: CancelBookingHandler,
    @Inject(GetBookingHandler) private readonly getBooking: GetBookingHandler,
    @Inject(GetCompanyBookingsHandler)
    private readonly getCompanyBookings: GetCompanyBookingsHandler,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Book a room; the caller is the organizer' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    schema: { type: 'string', format: 'uuid' },
    description: 'Repeating the key with the same booking within 24 h answers that booking again.',
  })
  @ApiCreatedResponse({ type: BookingResponse, headers: { ...LOCATION_HEADER, ...ETAG_HEADER } })
  @ApiProblems(400, 401, 403, 404, 409, 422)
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateBookingBody,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<BookingView> {
    assertEndsAfterStart(body.startTime, body.endTime);

    if (idempotencyKey !== undefined && !isUUID(idempotencyKey)) {
      throw new RequestValidationError([
        { field: 'Idempotency-Key', code: 'IS_UUID', message: 'Idempotency-Key must be a UUID' },
      ]);
    }

    const bookingId = await this.createBooking.execute(
      new CreateBookingCommand({
        organizer: organizerOf(actor),
        roomId: body.roomId,
        title: body.title,
        startTime: body.startTime,
        endTime: body.endTime,
        guestIds: body.guestIds ?? [],
        allowGuestsToEdit: body.allowGuestsToEdit ?? false,
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
      }),
    );

    response.setHeader('Location', `/${API_PREFIX}/bookings/${bookingId}`);

    return await this.readBack(actor, bookingId, response);
  }

  @Get()
  @ApiOperation({ summary: 'List the bookings of the caller company, by start time' })
  @ApiPageResponse(BookingResponse)
  @ApiProblems(400, 401, 403)
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListBookingsParams,
  ): Promise<PageResponse<BookingView>> {
    assertPeriod(query.from, query.to);

    const page = await this.getCompanyBookings.execute(
      new GetCompanyBookingsQuery({
        actor,
        from: query.from,
        to: query.to,
        status: query.status ?? 'CONFIRMED',
        onlyMine: query.participant === 'me',
        ...(query.roomId === undefined ? {} : { roomId: query.roomId }),
        ...toPageRequest(query),
      }),
    );

    return toPageResponse(page);
  }

  @Get(':bookingId')
  @ApiOperation({ summary: 'Read a booking of the caller company' })
  @ApiOkResponse({ type: BookingResponse, headers: ETAG_HEADER })
  @ApiProblems(400, 401, 403, 404)
  async get(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('bookingId') bookingId: string,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<BookingView> {
    return await this.readBack(actor, bookingId, response);
  }

  @Patch(':bookingId')
  @ApiOperation({ summary: 'Change a booking; send only the fields that change' })
  @IF_MATCH
  @ApiOkResponse({ type: BookingResponse, headers: ETAG_HEADER })
  @ApiProblems(400, 401, 403, 404, 409, 412, 422, 428)
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('bookingId') bookingId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: UpdateBookingBody,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<BookingView> {
    const expectedVersion = expectedVersionFrom(ifMatch);
    assertSomethingChanges(body);
    const time = timeChangeOf(body);

    await this.updateBooking.execute(
      new UpdateBookingCommand({
        actor,
        bookingId,
        expectedVersion,
        changes: {
          ...(body.roomId === undefined ? {} : { roomId: body.roomId }),
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(time === undefined ? {} : { time }),
          ...(body.guestIds === undefined ? {} : { guestIds: body.guestIds }),
          ...(body.allowGuestsToEdit === undefined
            ? {}
            : { allowGuestsToEdit: body.allowGuestsToEdit }),
        },
      }),
    );

    return await this.readBack(actor, bookingId, response);
  }

  @Post(':bookingId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a booking; it stays, with status CANCELLED' })
  @IF_MATCH
  @ApiOkResponse({ type: BookingResponse, headers: ETAG_HEADER })
  @ApiProblems(400, 401, 403, 404, 409, 412, 428)
  async cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('bookingId') bookingId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<BookingView> {
    const expectedVersion = expectedVersionFrom(ifMatch);

    await this.cancelBooking.execute(
      new CancelBookingCommand({ actor, bookingId, expectedVersion }),
    );

    return await this.readBack(actor, bookingId, response);
  }

  private async readBack(
    actor: AuthenticatedUser,
    bookingId: string,
    response: ServerResponse,
  ): Promise<BookingView> {
    const view = await this.getBooking.execute(new GetBookingQuery({ actor, bookingId }));

    response.setHeader('ETag', entityTagOf(view.version));

    return view;
  }
}

// @Roles keeps the building admin out, so whoever gets here belongs to a company.
function organizerOf(actor: AuthenticatedUser): OrganizerSnapshot {
  if (actor.companyId === null) {
    throw new ForbiddenActionError();
  }

  return { id: actor.id, companyId: actor.companyId };
}

function assertEndsAfterStart(startTime: Date, endTime: Date): void {
  if (endTime.getTime() <= startTime.getTime()) {
    throw invalid({
      field: 'endTime',
      code: 'END_NOT_AFTER_START',
      message: 'endTime must be after startTime',
    });
  }
}

function assertSomethingChanges(body: UpdateBookingBody): void {
  if (Object.values(body).every((value) => value === undefined)) {
    throw invalid({ code: 'EMPTY_BODY', message: 'The body must have at least one field.' });
  }
}

// The time moves as a whole: a new start with the old end could be anything.
function timeChangeOf(body: UpdateBookingBody): { startTime: Date; endTime: Date } | undefined {
  const { startTime, endTime } = body;

  if (startTime === undefined && endTime === undefined) {
    return undefined;
  }

  if (startTime === undefined || endTime === undefined) {
    const missing = startTime === undefined ? 'startTime' : 'endTime';

    throw invalid({
      field: missing,
      code: 'IS_DEFINED',
      message: 'startTime and endTime must be sent together',
    });
  }

  assertEndsAfterStart(startTime, endTime);

  return { startTime, endTime };
}

function assertPeriod(from: LocalDate, to: LocalDate): void {
  const days = (dayNumber(to) - dayNumber(from)) / DAY_MS + 1;

  if (days < 1 || days > MAX_PERIOD_DAYS) {
    throw invalid({
      field: 'to',
      code: 'INVALID_PERIOD',
      message: `to must be on or after from, and the period at most ${String(MAX_PERIOD_DAYS)} days long`,
    });
  }
}

function dayNumber(date: LocalDate): number {
  return Date.UTC(date.year, date.month - 1, date.day);
}

function invalid(error: FieldError): RequestValidationError {
  return new RequestValidationError([error]);
}
