import { applyDecorators } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';

import { ProblemDetailsResponse } from './problem-details.response';

// The meaning of each error status, as the table of docs/03 (section 2) gives it.
const PROBLEMS = {
  400: 'The request is badly written: invalid JSON, a missing field, a wrong type or a date without an offset.',
  401: 'The access token is missing, invalid or expired, or the credentials are wrong.',
  403: 'The role or the access rules of the resource do not allow the action.',
  404: 'The resource does not exist, or belongs to another company.',
  409: 'The current state of a resource prevents the action.',
  412: 'If-Match does not match the current version.',
  422: 'The request is well written but breaks a business rule.',
  428: 'If-Match is required and missing.',
  429: 'Too many requests, or too many login attempts. Try again after Retry-After seconds.',
  503: 'The service is busy and gave up before doing the work. Try again after Retry-After seconds.',
} as const;

export type ProblemStatus = keyof typeof PROBLEMS;

// What any route may answer, whatever it does: they all count against the request
// limit, and they all reach the database, which may take too long.
const ON_EVERY_ROUTE: readonly ProblemStatus[] = [429, 503];
const WITH_RETRY_AFTER: readonly ProblemStatus[] = [429, 503];

// Documents the errors a route may answer, all in the format of problem details.
export const ApiProblems = (...statuses: ProblemStatus[]): MethodDecorator & ClassDecorator =>
  applyDecorators(
    ApiExtraModels(ProblemDetailsResponse),
    ...[...new Set([...statuses, ...ON_EVERY_ROUTE])].map((status) =>
      ApiResponse({
        status,
        description: PROBLEMS[status],
        content: {
          'application/problem+json': {
            schema: { $ref: getSchemaPath(ProblemDetailsResponse) },
          },
        },
        ...(WITH_RETRY_AFTER.includes(status)
          ? {
              headers: {
                'Retry-After': {
                  description: 'Seconds to wait before trying again.',
                  required: true,
                  schema: { type: 'integer' },
                },
              },
            }
          : {}),
      }),
    ),
  );
