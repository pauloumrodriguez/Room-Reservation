import type { ServerResponse } from 'node:http';

import type { AuthenticatedRequest } from './authenticated-user';
import { REQUEST_ID_HEADER } from './request-id.middleware';

// Express keeps the path as it was asked for, and fills in ip from the connection or,
// behind proxies it was told to trust, from X-Forwarded-For.
type LoggedRequest = AuthenticatedRequest & { ip?: string; originalUrl?: string };

export interface RequestLogFields {
  traceId: string;
  method: string;
  path: string;
  ip: string | null;
  userId: string | null;
  companyId: string | null;
}

// The path asked for, without the query string: a query may carry an email or a token.
export function pathOf(request: LoggedRequest): string {
  return (request.originalUrl ?? request.url ?? '').split('?')[0] ?? '';
}

// The X-Request-Id of the response, which errors repeat as traceId.
export function traceIdOf(response: ServerResponse): string {
  const id = response.getHeader(REQUEST_ID_HEADER);

  return typeof id === 'string' ? id : '';
}

// What every log entry about a request says of it: enough to find the request and who
// sent it, and never what it carried. The body, the headers and the query string stay
// out, so no password, token or email reaches the log.
export function requestLogFields(
  request: LoggedRequest,
  response: ServerResponse,
): RequestLogFields {
  return {
    traceId: traceIdOf(response),
    method: request.method ?? '',
    path: pathOf(request),
    ip: request.ip ?? null,
    userId: request.caller?.id ?? null,
    companyId: request.caller?.companyId ?? null,
  };
}
