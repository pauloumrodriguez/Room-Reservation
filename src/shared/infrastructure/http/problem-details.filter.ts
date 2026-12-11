import type { IncomingMessage, ServerResponse } from 'node:http';

import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';

import { problemFrom } from './problem-details';
import { requestLogFields } from './request-log';
import { sendProblem } from './send-problem';

// Turns every error that leaves a controller into an application/problem+json response.
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<IncomingMessage>();
    const response = http.getResponse<ServerResponse>();
    const problem = problemFrom(exception);

    // What the client is not told goes to the log, beside the request it happened in.
    if (problem.status >= 500) {
      this.logger.error({
        ...requestLogFields(request, response),
        status: problem.status,
        error: exception,
      });
    }

    sendProblem(request, response, problem);
  }
}
