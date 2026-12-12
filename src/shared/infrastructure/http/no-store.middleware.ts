import type { IncomingMessage, ServerResponse } from 'node:http';

// What the API answers depends on who asks and on when, so no browser and no proxy may
// keep a response to serve it again.
export function noStore(
  _request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
): void {
  response.setHeader('Cache-Control', 'no-store');
  next();
}
