import {
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

import { BookingConflictError } from '../../../modules/booking/domain/errors/booking-conflict.error';
import { BookingEditForbiddenError } from '../../../modules/booking/domain/errors/booking-edit-forbidden.error';
import { BookingNotFoundError } from '../../../modules/booking/domain/errors/booking-not-found.error';
import { BookingTooShortError } from '../../../modules/booking/domain/errors/booking-too-short.error';
import { ConcurrentModificationError } from '../../../modules/booking/domain/errors/concurrent-modification.error';
import { RoomInactiveError } from '../../../modules/booking/domain/errors/room-inactive.error';
import { InvalidCredentialsError } from '../../../modules/iam/domain/errors/invalid-credentials.error';
import { InvalidRefreshTokenError } from '../../../modules/iam/domain/errors/invalid-refresh-token.error';
import { TooManyAttemptsError } from '../../../modules/iam/domain/errors/too-many-attempts.error';
import { UnauthenticatedError } from '../../../modules/iam/domain/errors/unauthenticated.error';
import { DomainError } from '../../domain/domain-error';
import { RuleViolationsError } from '../../domain/rule-violations-error';
import { DatabaseBusyError } from '../database/database-busy.error';
import { problemFrom, toProblemDetails } from './problem-details';
import { RequestValidationError } from './request-validation.error';

class BrandNewError extends DomainError {
  readonly code = 'BRAND_NEW';
}

describe('problemFrom', () => {
  it('gives a domain error the status of its code and keeps its message', () => {
    expect(problemFrom(new BookingConflictError())).toEqual({
      status: 409,
      code: 'BOOKING_CONFLICT',
      detail: new BookingConflictError().message,
    });
  });

  it.each([
    [new BookingEditForbiddenError(), 403],
    [new BookingNotFoundError(), 404],
    [new ConcurrentModificationError(), 412],
    [new RoomInactiveError(), 422],
    [new InvalidCredentialsError(), 401],
    [new InvalidRefreshTokenError(), 401],
    [new UnauthenticatedError(), 401],
  ])('maps %s to %i', (error, status) => {
    expect(problemFrom(error).status).toBe(status);
  });

  it.each([
    new InvalidCredentialsError(),
    new InvalidRefreshTokenError(),
    new UnauthenticatedError(),
    new UnauthorizedException(),
  ])('tells the client of every 401 how to authenticate (%s)', (error) => {
    expect(problemFrom(error)).toMatchObject({
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer' },
    });
  });

  it('tells nobody how to authenticate when that is not the problem', () => {
    expect(problemFrom(new BookingEditForbiddenError()).headers).toBeUndefined();
    expect(problemFrom(new TooManyAttemptsError(120)).headers).toEqual({ 'Retry-After': '120' });
  });

  it('tells the client when to try again after too many attempts', () => {
    expect(problemFrom(new TooManyAttemptsError(120))).toEqual({
      status: 429,
      code: 'TOO_MANY_ATTEMPTS',
      detail: new TooManyAttemptsError(120).message,
      headers: { 'Retry-After': '120' },
    });
  });

  it('asks the client to try again in a moment when the database took too long', () => {
    expect(problemFrom(new DatabaseBusyError())).toEqual({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      detail: 'The service is busy. Try again in a moment.',
      headers: { 'Retry-After': '1' },
    });
  });

  it('lists every broken business rule', () => {
    const problem = problemFrom(
      new RuleViolationsError([new BookingTooShortError(), new RoomInactiveError()]),
    );

    expect(problem).toMatchObject({ status: 422, code: 'RULE_VIOLATIONS' });
    expect(problem.errors).toEqual([
      { code: 'BOOKING_TOO_SHORT', message: new BookingTooShortError().message },
      { code: 'ROOM_INACTIVE', message: new RoomInactiveError().message },
    ]);
  });

  it('reports invalid request fields as a validation error', () => {
    const fieldErrors = [{ field: 'email', code: 'IS_EMAIL', message: 'email must be an email' }];

    expect(problemFrom(new RequestValidationError(fieldErrors))).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
      detail: 'The request is not valid.',
      errors: fieldErrors,
    });
  });

  it('treats a bad request from the framework, such as broken JSON, as a validation error', () => {
    expect(problemFrom(new BadRequestException('Unexpected end of JSON input'))).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
      detail: 'Unexpected end of JSON input',
    });
  });

  it('treats a bad request Express reports, such as a body it cannot unpack, the same way', () => {
    expect(problemFrom(new HttpException('Bad Request', 400))).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
      detail: 'Bad Request',
    });
  });

  it('keeps the status of any other framework error and names its code after it', () => {
    expect(problemFrom(new NotFoundException('Cannot GET /api/v1/nothing'))).toEqual({
      status: 404,
      code: 'NOT_FOUND',
      detail: 'Cannot GET /api/v1/nothing',
    });
  });

  it('says in its own words that a body is too large, which Express reports in lower case', () => {
    expect(problemFrom(new PayloadTooLargeException('request entity too large'))).toEqual({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      detail: 'The body of the request is too large.',
    });
  });

  it.each<[HttpException, number, string]>([
    [new InternalServerErrorException('replica 10.0.0.7 is down'), 500, 'INTERNAL_ERROR'],
    [new ServiceUnavailableException('replica 10.0.0.7 is down'), 503, 'SERVICE_UNAVAILABLE'],
    [new GatewayTimeoutException('replica 10.0.0.7 is down'), 504, 'GATEWAY_TIMEOUT'],
  ])(
    'keeps the message of a server fault to itself, even when the framework threw it (%s)',
    (error, status, code) => {
      expect(problemFrom(error)).toEqual({
        status,
        code,
        detail: 'An unexpected error occurred.',
      });
    },
  );

  it('hides what went wrong in an unexpected error', () => {
    expect(problemFrom(new Error('connection to 10.0.0.5 refused'))).toEqual({
      status: 500,
      code: 'INTERNAL_ERROR',
      detail: 'An unexpected error occurred.',
    });
  });

  it('treats a domain error with no known status as unexpected', () => {
    expect(problemFrom(new BrandNewError('new rule')).status).toBe(500);
  });
});

describe('toProblemDetails', () => {
  it('builds the RFC 9457 body of the API contract', () => {
    const body = toProblemDetails(
      { status: 409, code: 'BOOKING_CONFLICT', detail: 'Taken.' },
      '/api/v1/bookings',
      'trace-1',
    );

    expect(body).toEqual({
      type: 'https://docs.room-booking.dev/errors/booking-conflict',
      title: 'Booking conflict',
      status: 409,
      code: 'BOOKING_CONFLICT',
      detail: 'Taken.',
      instance: '/api/v1/bookings',
      traceId: 'trace-1',
    });
  });

  it('adds the list of errors when there is one', () => {
    const errors = [{ code: 'ROOM_INACTIVE', message: 'Closed.' }];

    const body = toProblemDetails(
      { status: 422, code: 'RULE_VIOLATIONS', detail: '1 violation', errors },
      '/api/v1/bookings',
      'trace-1',
    );

    expect(body.errors).toEqual(errors);
  });

  it('keeps the response headers out of the body', () => {
    const body = toProblemDetails(
      { status: 429, code: 'TOO_MANY_ATTEMPTS', detail: 'Wait.', headers: { 'Retry-After': '60' } },
      '/api/v1/auth/login',
      'trace-1',
    );

    expect(body).not.toHaveProperty('headers');
  });
});
