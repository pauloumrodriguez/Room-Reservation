import { STATUS_CODES } from 'node:http';

import { HttpException, HttpStatus } from '@nestjs/common';

import { DomainError } from '../../domain/domain-error';
import { RuleViolationsError } from '../../domain/rule-violations-error';
import { STATUS_BY_ERROR_CODE } from './error-statuses';
import { type FieldError, RequestValidationError } from './request-validation.error';

const ERROR_TYPE_BASE = 'https://docs.room-booking.dev/errors/';

export interface Problem {
  status: number;
  code: string;
  detail: string;
  errors?: readonly FieldError[];
  // Response headers, such as Retry-After. They never go in the body.
  headers?: Readonly<Record<string, string>>;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  errors?: readonly FieldError[];
  instance: string;
  traceId: string;
}

const UNEXPECTED: Problem = {
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  code: 'INTERNAL_ERROR',
  detail: 'An unexpected error occurred.',
};

// Errors Express reports in its own words, said in the words of the API.
const DETAIL_BY_STATUS: Readonly<Record<number, string>> = {
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'The body of the request is too large.',
};

// Decides what the client is told about an error. Anything the API does not
// recognize becomes a 500 without its message, which could expose internals.
// Every 401 also says how to authenticate, as HTTP asks of that status.
export function problemFrom(error: unknown): Problem {
  const problem = describe(error);

  return problem.status === (HttpStatus.UNAUTHORIZED as number)
    ? { ...problem, headers: { ...problem.headers, 'WWW-Authenticate': 'Bearer' } }
    : problem;
}

function describe(error: unknown): Problem {
  if (error instanceof RequestValidationError) {
    return {
      status: HttpStatus.BAD_REQUEST,
      code: 'VALIDATION_ERROR',
      detail: error.message,
      errors: error.errors,
    };
  }

  if (error instanceof DomainError) {
    const status = STATUS_BY_ERROR_CODE[error.code];

    if (status === undefined) {
      return UNEXPECTED;
    }

    const problem: Problem = { status, code: error.code, detail: error.message };

    if (error instanceof RuleViolationsError) {
      problem.errors = error.violations.map(({ code, message }) => ({ code, message }));
    }

    if (canRetryLater(error)) {
      problem.headers = { 'Retry-After': String(error.retryAfterSeconds) };
    }

    return problem;
  }

  if (error instanceof HttpException) {
    const status = error.getStatus();

    // A fault of the server keeps its status, which tells the client whether to try
    // again, and loses its message, which was written for the log.
    if (status >= (HttpStatus.INTERNAL_SERVER_ERROR as number)) {
      return status === UNEXPECTED.status
        ? UNEXPECTED
        : { ...UNEXPECTED, status, code: codeForHttpStatus(status) };
    }

    return {
      status,
      code:
        status === (HttpStatus.BAD_REQUEST as number)
          ? 'VALIDATION_ERROR'
          : codeForHttpStatus(status),
      detail: DETAIL_BY_STATUS[status] ?? error.message,
    };
  }

  return UNEXPECTED;
}

export function toProblemDetails(
  problem: Problem,
  instance: string,
  traceId: string,
): ProblemDetails {
  return {
    type: ERROR_TYPE_BASE + problem.code.toLowerCase().replaceAll('_', '-'),
    title: titleOf(problem.code),
    status: problem.status,
    code: problem.code,
    detail: problem.detail,
    ...(problem.errors === undefined ? {} : { errors: problem.errors }),
    instance,
    traceId,
  };
}

// An error that knows when the client may try again, such as TOO_MANY_ATTEMPTS.
// Checked by shape, so this file does not depend on the module that throws it.
function canRetryLater(error: DomainError): error is DomainError & { retryAfterSeconds: number } {
  return 'retryAfterSeconds' in error && typeof error.retryAfterSeconds === 'number';
}

// 404 becomes NOT_FOUND, 405 becomes METHOD_NOT_ALLOWED, and so on.
function codeForHttpStatus(status: number): string {
  return (STATUS_CODES[status] ?? 'Error').toUpperCase().replaceAll(/[^A-Z]+/g, '_');
}

// BOOKING_CONFLICT becomes "Booking conflict".
function titleOf(code: string): string {
  const words = code.toLowerCase().replaceAll('_', ' ');

  return words.charAt(0).toUpperCase() + words.slice(1);
}
