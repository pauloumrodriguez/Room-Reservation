import type { IncomingMessage, ServerResponse } from 'node:http';

import { type Problem, toProblemDetails } from './problem-details';
import { pathOf, traceIdOf } from './request-log';

// Writes a problem as the application/problem+json response of the request, with the
// path asked for as instance and the X-Request-Id of the response as traceId.
export function sendProblem(
  request: IncomingMessage,
  response: ServerResponse,
  problem: Problem,
): void {
  const body = toProblemDetails(problem, pathOf(request), traceIdOf(response));

  response.statusCode = problem.status;

  for (const [name, value] of Object.entries(problem.headers ?? {})) {
    response.setHeader(name, value);
  }

  response.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
  response.end(JSON.stringify(body));
}
