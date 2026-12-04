import type { INestApplication } from '@nestjs/common';

import {
  buildOpenApiDocument,
  serveOpenApiDocument,
} from './shared/infrastructure/http/openapi/openapi-document';
import { ProblemDetailsFilter } from './shared/infrastructure/http/problem-details.filter';
import { requestId } from './shared/infrastructure/http/request-id.middleware';
import { createValidationPipe } from './shared/infrastructure/http/validation-pipe';

export const API_PREFIX = 'api/v1';

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health'] });
  app.use(requestId);
  // After the prefix, so the document has the real paths, and after the request id,
  // so /docs answers with one too.
  serveOpenApiDocument(app, buildOpenApiDocument(app));
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}
