import type { INestApplication } from '@nestjs/common';

import { ProblemDetailsFilter } from './shared/infrastructure/http/problem-details.filter';
import { requestId } from './shared/infrastructure/http/request-id.middleware';
import { createValidationPipe } from './shared/infrastructure/http/validation-pipe';

export const API_PREFIX = 'api/v1';

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health'] });
  app.use(requestId);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}
