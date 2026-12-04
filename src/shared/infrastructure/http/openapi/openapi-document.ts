import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import { ProblemDetailsResponse } from './problem-details.response';

export const OPENAPI_UI_PATH = 'docs';
export const OPENAPI_JSON_PATH = 'docs/openapi.json';

const DESCRIPTION = [
  'Meeting room bookings for the companies of a shared corporate building.',
  'Every route but login, refresh and health takes an access token from POST /api/v1/auth/login.',
  'Dates and times go in with an offset and come back in UTC. Every response carries X-Request-Id, which errors repeat as traceId.',
].join(' ');

// The OpenAPI document of every route the application has. It reads the decorators of
// the controllers only: building it neither starts the server nor reaches the database.
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Room Reservation API')
    .setDescription(DESCRIPTION)
    .setVersion('1')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .build();

  return SwaggerModule.createDocument(app, config, { extraModels: [ProblemDetailsResponse] });
}

// Swagger UI at /docs and the document at /docs/openapi.json, outside /api/v1 and open
// to anyone: the document holds no secret, only the shape of routes that need a token.
export function serveOpenApiDocument(app: INestApplication, document: OpenAPIObject): void {
  SwaggerModule.setup(OPENAPI_UI_PATH, app, document, {
    useGlobalPrefix: false,
    raw: ['json'],
    jsonDocumentUrl: OPENAPI_JSON_PATH,
    customSiteTitle: 'Room Reservation API',
  });
}
