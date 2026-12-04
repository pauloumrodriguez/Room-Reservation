import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';

import type { ProblemDetails } from '../problem-details';
import type { FieldError } from '../request-validation.error';

@ApiSchema({ name: 'FieldError' })
export class FieldErrorResponse implements FieldError {
  @ApiPropertyOptional({
    description: 'The field of the body, the query or the path that broke the rule.',
    example: 'startTime',
  })
  field?: string;

  @ApiProperty({ example: 'OUTSIDE_BUSINESS_HOURS' })
  code!: string;

  @ApiProperty({ example: 'The booking must be between 08:00 and 23:00.' })
  message!: string;
}

// The body of every error (RFC 9457). Clients decide by code, never by the message.
@ApiSchema({ name: 'ProblemDetails' })
export class ProblemDetailsResponse implements ProblemDetails {
  @ApiProperty({
    format: 'uri',
    example: 'https://docs.room-booking.dev/errors/booking-conflict',
  })
  type!: string;

  @ApiProperty({ example: 'Booking conflict' })
  title!: string;

  @ApiProperty({ type: 'integer', example: 409 })
  status!: number;

  @ApiProperty({ example: 'BOOKING_CONFLICT' })
  code!: string;

  @ApiProperty({
    example: 'The room already has a confirmed booking that overlaps this time slot.',
  })
  detail!: string;

  @ApiPropertyOptional({
    type: [FieldErrorResponse],
    description: 'Every broken rule at once, on 400 and 422.',
  })
  errors?: FieldErrorResponse[];

  @ApiProperty({ example: '/api/v1/bookings' })
  instance!: string;

  @ApiProperty({
    description: 'The X-Request-Id of the request.',
    example: '01JDX3Q0R8M2K6N4P9T5V7W1YZ',
  })
  traceId!: string;
}
