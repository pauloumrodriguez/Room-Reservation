import { ApiProperty, ApiSchema } from '@nestjs/swagger';

import type { BookingSummary } from '../../application/ports/availability-reader';
import type { BookingView, PersonView } from '../../application/ports/booking-view-reader';
import type {
  DayAvailability,
  OccupiedSlot,
  RoomAvailability,
} from '../../application/queries/day-availability';
import type { BookingStatus } from '../../domain/booking';

// The responses of the booking and availability routes, for the OpenAPI document. They
// implement the views the application answers with, so the compiler catches a field
// that drifts.

const BOOKING_STATUSES: readonly BookingStatus[] = ['CONFIRMED', 'CANCELLED'];

@ApiSchema({ name: 'Person' })
export class PersonResponse implements PersonView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ana Souza' })
  name!: string;
}

@ApiSchema({ name: 'Booking' })
export class BookingResponse implements BookingView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  roomId!: string;

  @ApiProperty({ example: 'Sprint planning' })
  title!: string;

  @ApiProperty({ type: 'string', format: 'date-time', example: '2026-12-01T14:00:00.000Z' })
  startTime!: Date;

  @ApiProperty({ type: 'string', format: 'date-time', example: '2026-12-01T15:30:00.000Z' })
  endTime!: Date;

  @ApiProperty({ enum: BOOKING_STATUSES })
  status!: BookingStatus;

  @ApiProperty({ type: PersonResponse })
  organizer!: PersonResponse;

  @ApiProperty({ type: [PersonResponse], description: 'Sorted by name.' })
  guests!: PersonResponse[];

  @ApiProperty()
  allowGuestsToEdit!: boolean;

  @ApiProperty({ type: 'integer', minimum: 1, description: 'The same number as the ETag.' })
  version!: number;

  @ApiProperty({ type: 'string', format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: 'string', format: 'date-time' })
  updatedAt!: Date;
}

@ApiSchema({ name: 'BookingSummary' })
export class BookingSummaryResponse implements BookingSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Sprint planning' })
  title!: string;

  @ApiProperty({ type: PersonResponse })
  organizer!: PersonResponse;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'The guests, not counting the organizer.',
  })
  guestCount!: number;
}

@ApiSchema({ name: 'OccupiedSlot' })
export class OccupiedSlotResponse implements OccupiedSlot {
  @ApiProperty({ type: 'string', format: 'date-time' })
  startTime!: Date;

  @ApiProperty({ type: 'string', format: 'date-time' })
  endTime!: Date;

  @ApiProperty({ enum: ['OCCUPIED'] })
  availability!: 'OCCUPIED';

  @ApiProperty({
    type: BookingSummaryResponse,
    nullable: true,
    description:
      'null for a booking of another company, and for every booking the building admin sees.',
  })
  booking!: BookingSummaryResponse | null;
}

@ApiSchema({ name: 'RoomAvailability' })
export class RoomAvailabilityResponse implements RoomAvailability {
  @ApiProperty({ format: 'uuid' })
  roomId!: string;

  @ApiProperty({ example: 'Ipe Room' })
  name!: string;

  @ApiProperty({ type: 'integer', example: 8 })
  capacity!: number;

  @ApiProperty({ type: [OccupiedSlotResponse], description: 'Sorted by start time.' })
  occupied!: OccupiedSlotResponse[];
}

@ApiSchema({ name: 'BusinessHours' })
class BusinessHoursResponse {
  @ApiProperty({ example: '08:00' })
  opensAt!: string;

  @ApiProperty({ example: '23:00' })
  closesAt!: string;
}

@ApiSchema({ name: 'DayAvailability' })
export class DayAvailabilityResponse implements DayAvailability {
  @ApiProperty({ format: 'date', example: '2026-12-01' })
  date!: string;

  @ApiProperty({ example: 'America/Sao_Paulo' })
  timezone!: string;

  @ApiProperty({ type: BusinessHoursResponse })
  businessHours!: BusinessHoursResponse;

  @ApiProperty({ type: 'integer', example: 15 })
  slotMinutes!: number;

  @ApiProperty({ type: [RoomAvailabilityResponse], description: 'Sorted by name.' })
  rooms!: RoomAvailabilityResponse[];
}
