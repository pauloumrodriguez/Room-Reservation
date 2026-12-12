import { REQUEST_ID_HEADER } from './request-id.middleware';

// What a page of an allowed origin may send to the API and read from its responses.
// A page of any other origin gets its answer without Access-Control-Allow-Origin, and
// its browser keeps the answer from it. Credentials of the browser, such as cookies,
// are never allowed: the API only knows the access token of the Authorization header.
export function corsFor(allowedOrigins: readonly string[]) {
  return {
    origin: [...allowedOrigins],
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'If-Match',
      'Idempotency-Key',
      REQUEST_ID_HEADER,
    ],
    // Without this list a browser shows a page only a few headers, and none of these.
    exposedHeaders: [
      'ETag',
      'Location',
      'Retry-After',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      REQUEST_ID_HEADER,
    ],
  };
}
