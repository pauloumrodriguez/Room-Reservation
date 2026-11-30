import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const REQUEST_ID_HEADER = 'X-Request-Id';

// Only ids that are safe to echo back in a header and in a log line.
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

// Keeps the caller's X-Request-Id, or creates one, and returns it in every
// response. Error bodies repeat it as traceId, so a client can quote it.
export function requestId(
  request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
): void {
  const received = request.headers['x-request-id'];
  const id =
    typeof received === 'string' && SAFE_REQUEST_ID.test(received) ? received : randomUUID();

  response.setHeader(REQUEST_ID_HEADER, id);
  next();
}
