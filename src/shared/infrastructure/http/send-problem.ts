import type { IncomingMessage, ServerResponse } from 'node:http';

import { type Problem, toProblemDetails } from './problem-details';
import { REQUEST_ID_HEADER } from './request-id.middleware';

// Writes a problem as the application/problem+json response of the request, with the
// path asked for as instance and the X-Request-Id of the response as traceId.
export function sendProblem(
  request: IncomingMessage & { originalUrl?: string },
  response: ServerResponse,
  problem: Problem,
): void {
  const url = request.originalUrl ?? request.url ?? '';
  const traceId = response.getHeader(REQUEST_ID_HEADER);
  const body = toProblemDetails(
    problem,
    url.split('?')[0] ?? '',
    typeof traceId === 'string' ? traceId : '',
  );

  response.statusCode = problem.status;

  for (const [name, value] of Object.entries(problem.headers ?? {})) {
    response.setHeader(name, value);
  }

  response.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
  response.end(JSON.stringify(body));
}
