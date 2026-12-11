import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Clock } from '../../application/clock';
import { FixedWindowCounter, type Quota } from './fixed-window-counter';
import { sendProblem } from './send-problem';

export interface RequestLimits {
  windowSeconds: number;
  // Requests of each caller with a valid access token, wherever they come from.
  perUser: number;
  // Requests of each address that come without one.
  perAddress: number;
}

// Callers of a company share the address of their office, so a caller who is
// identified is counted alone and has more room than an address has.
export const REQUEST_LIMITS: RequestLimits = { windowSeconds: 60, perUser: 120, perAddress: 60 };

export interface RequestLimitOptions {
  limits: RequestLimits;
  clock: Clock;
  // The id of the user an Authorization header proves is calling, if it proves any.
  userOf: (authorization: string | undefined) => Promise<string | undefined>;
}

// Express fills in ip from the connection, or from X-Forwarded-For when it was told
// how many proxies to trust.
type CountedRequest = IncomingMessage & { ip?: string; originalUrl?: string };

// Counts every request before anything else looks at it, the body included. Each
// response says what is left of the limit, and a request past it stops here with 429.
// The counts live in the memory of the instance: with several instances, a caller that
// reaches them all gets the limit of each one.
export function requestLimit({ limits, clock, userOf }: RequestLimitOptions) {
  const counter = new FixedWindowCounter(limits.windowSeconds);

  return async (
    request: CountedRequest,
    response: ServerResponse,
    next: () => void,
  ): Promise<void> => {
    const userId = await userOf(request.headers.authorization);
    const quota =
      userId === undefined
        ? counter.hit(`address:${request.ip ?? ''}`, limits.perAddress, clock.now())
        : counter.hit(`user:${userId}`, limits.perUser, clock.now());

    response.setHeader('RateLimit-Limit', quota.limit);
    response.setHeader('RateLimit-Remaining', quota.remaining);
    response.setHeader('RateLimit-Reset', quota.resetSeconds);

    if (quota.exceeded) {
      sendProblem(request, response, tooManyRequests(quota));
      return;
    }

    next();
  };
}

function tooManyRequests(quota: Quota) {
  return {
    status: 429,
    code: 'TOO_MANY_REQUESTS',
    detail: 'Too many requests. Try again later.',
    headers: { 'Retry-After': String(quota.resetSeconds) },
  };
}
