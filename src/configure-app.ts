import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { AppConfig } from './config/app-config';
import { APP_CONFIG } from './config/app-config.module';
import { readAccessToken } from './modules/iam/infrastructure/jwt-access-token-reader';
import { API_PREFIX } from './shared/infrastructure/http/api-prefix';
import {
  buildOpenApiDocument,
  serveOpenApiDocument,
} from './shared/infrastructure/http/openapi/openapi-document';
import { ProblemDetailsFilter } from './shared/infrastructure/http/problem-details.filter';
import { requestId } from './shared/infrastructure/http/request-id.middleware';
import {
  REQUEST_LIMITS,
  requestLimit,
  type RequestLimits,
} from './shared/infrastructure/http/request-limit.middleware';
import { createValidationPipe } from './shared/infrastructure/http/validation-pipe';
import { SystemClock } from './shared/infrastructure/system-clock';

export function configureApp(
  app: NestExpressApplication,
  limits: RequestLimits = REQUEST_LIMITS,
): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  const jwt = app.get(JwtService);

  // Before anything reads the address of a caller: with a proxy in front, the address
  // of the connection is the one of the proxy.
  app.set('trust proxy', config.trustProxyHops);
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health'] });
  app.use(requestId);
  // Middleware added here runs before the body parser, which Nest adds when the app
  // starts: a request over the limit is refused without its body being read.
  app.use(
    `/${API_PREFIX}`,
    requestLimit({
      limits,
      clock: app.get(SystemClock),
      userOf: async (authorization) => (await readAccessToken(jwt, authorization))?.id,
    }),
  );
  // After the prefix, so the document has the real paths, and after the request id,
  // so /docs answers with one too.
  serveOpenApiDocument(app, buildOpenApiDocument(app));
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}
