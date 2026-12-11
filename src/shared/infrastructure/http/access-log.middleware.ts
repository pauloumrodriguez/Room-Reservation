import type { IncomingMessage, ServerResponse } from 'node:http';

import { Logger } from '@nestjs/common';

import { requestLogFields } from './request-log';

// One log entry for each request, written when its response is over: who asked for
// what, the status they got and how long it took. A refusal (4xx) is a warning and a
// fault of the server (5xx) an error, so each can be looked for alone.
export function accessLog(elapsedMs: () => number = () => performance.now()) {
  const logger = new Logger('Http');

  return (request: IncomingMessage, response: ServerResponse, next: () => void): void => {
    const startedAt = elapsedMs();

    response.once('finish', () => {
      const { traceId, method, path, ...who } = requestLogFields(request, response);
      const status = response.statusCode;
      const entry = {
        traceId,
        method,
        path,
        status,
        durationMs: Math.round(elapsedMs() - startedAt),
        ...who,
      };

      if (status >= 500) {
        logger.error(entry);
      } else if (status >= 400) {
        logger.warn(entry);
      } else {
        logger.log(entry);
      }
    });

    next();
  };
}
