import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { AppConfig } from './config/app-config';
import { APP_CONFIG } from './config/app-config.module';
import { identifyCaller } from './modules/iam/infrastructure/http/identify-caller.middleware';
import { accessLog } from './shared/infrastructure/http/access-log.middleware';
import { API_PREFIX } from './shared/infrastructure/http/api-prefix';
import { corsFor } from './shared/infrastructure/http/cors';
import { noStore } from './shared/infrastructure/http/no-store.middleware';
import {
  buildOpenApiDocument,
  OPENAPI_UI_PATH,
  serveOpenApiDocument,
} from './shared/infrastructure/http/openapi/openapi-document';
import { ProblemDetailsFilter } from './shared/infrastructure/http/problem-details.filter';
import { MAX_BODY_BYTES } from './shared/infrastructure/http/request-body';
import { requestId } from './shared/infrastructure/http/request-id.middleware';
import {
  REQUEST_LIMITS,
  requestLimit,
  type RequestLimits,
} from './shared/infrastructure/http/request-limit.middleware';
import {
  documentationPolicy,
  securityHeaders,
} from './shared/infrastructure/http/security-headers.middleware';
import { refuseUnusableInput } from './shared/infrastructure/http/unusable-input.middleware';
import { createValidationPipe } from './shared/infrastructure/http/validation-pipe';
import { SystemClock } from './shared/infrastructure/system-clock';

export function configureApp(
  app: NestExpressApplication,
  limits: RequestLimits = REQUEST_LIMITS,
): void {
  const config = app.get<AppConfig>(APP_CONFIG);

  // Before anything reads the address of a caller: with a proxy in front, the address
  // of the connection is the one of the proxy.
  app.set('trust proxy', config.trustProxyHops);
  // Express tags every body it sends, and nothing here asks for that. The only ETag
  // left is the version of a booking, which its routes write themselves.
  app.set('etag', false);
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health'] });

  // Every request goes through what is added here, in this order, before the body
  // parser and before any route: a request refused on the way costs no reading of JSON.
  app.use(requestId);
  app.use(accessLog());
  app.use(securityHeaders);
  app.use(`/${OPENAPI_UI_PATH}`, documentationPolicy);
  if (config.corsAllowedOrigins.length > 0) {
    app.enableCors(corsFor(config.corsAllowedOrigins));
  }

  app.use(`/${API_PREFIX}`, noStore);
  app.use(`/${API_PREFIX}`, identifyCaller(app.get(JwtService)));
  app.use(`/${API_PREFIX}`, requestLimit({ limits, clock: app.get(SystemClock) }));
  // The only body a route ever sees is JSON, up to the limit. Nest adds its own parsers
  // when the app starts, one of JSON and one of forms, unless it finds one of each kind
  // already here: the one of forms left here reads no content type at all.
  app.useBodyParser('json', { limit: MAX_BODY_BYTES });
  app.useBodyParser('urlencoded', { type: () => false });
  app.use(`/${API_PREFIX}`, refuseUnusableInput);

  // After the prefix, so the document has the real paths, and after the request id,
  // so /docs answers with one too.
  serveOpenApiDocument(app, buildOpenApiDocument(app));
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}
