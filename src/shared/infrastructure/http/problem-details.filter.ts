import type { IncomingMessage, ServerResponse } from 'node:http';

import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';

import { problemFrom } from './problem-details';
import { sendProblem } from './send-problem';

// Turns every error that leaves a controller into an application/problem+json response.
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const problem = problemFrom(exception);

    if (problem.status >= 500) {
      this.logger.error(exception);
    }

    sendProblem(http.getRequest<IncomingMessage>(), http.getResponse<ServerResponse>(), problem);
  }
}
