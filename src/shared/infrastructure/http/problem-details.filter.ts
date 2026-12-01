import type { IncomingMessage, ServerResponse } from 'node:http';

import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';

import { problemFrom, toProblemDetails } from './problem-details';
import { REQUEST_ID_HEADER } from './request-id.middleware';

// Turns every error that leaves a controller into an application/problem+json response.
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<IncomingMessage & { originalUrl?: string }>();
    const response = http.getResponse<ServerResponse>();
    const problem = problemFrom(exception);

    if (problem.status >= 500) {
      this.logger.error(exception);
    }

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
}
