import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import { API_PREFIX } from '../api-prefix';
import { REQUEST_LIMITS } from '../request-limit.middleware';
import { problemResponse } from './api-problems.decorator';
import { ProblemDetailsResponse } from './problem-details.response';

export const OPENAPI_UI_PATH = 'docs';
export const OPENAPI_JSON_PATH = 'docs/openapi.json';

const DESCRIPTION = [
  'Meeting room bookings for the companies of a shared corporate building.',
  'Every route but login, refresh and health takes an access token from POST /api/v1/auth/login.',
  'Dates and times go in with an offset and come back in UTC. Every response carries X-Request-Id, which errors repeat as traceId.',
  'Requests under /api/v1 are limited per user and per address, and the RateLimit headers of each response say what is left.',
  'Bodies are JSON only, and no response of /api/v1 may be cached.',
].join(' ');

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

type Headers = NonNullable<NonNullable<OpenAPIObject['components']>['headers']>;

// What the request limit (request-limit.middleware.ts) writes in every response.
const RATE_LIMIT_HEADERS: Headers = {
  'RateLimit-Limit': {
    description: [
      `Requests the caller may send in each window of ${String(REQUEST_LIMITS.windowSeconds)} seconds:`,
      `${String(REQUEST_LIMITS.perUser)} with a valid access token, counted by user,`,
      `and ${String(REQUEST_LIMITS.perAddress)} without one, counted by address.`,
    ].join(' '),
    required: true,
    schema: { type: 'integer' },
  },
  'RateLimit-Remaining': {
    description: 'Requests the caller still has in the current window.',
    required: true,
    schema: { type: 'integer' },
  },
  'RateLimit-Reset': {
    description: 'Seconds until the window turns and the count starts again.',
    required: true,
    schema: { type: 'integer' },
  },
};

// The OpenAPI document of every route the application has. It reads the decorators of
// the controllers only: building it neither starts the server nor reaches the database.
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Room Reservation API')
    .setDescription(DESCRIPTION)
    .setVersion('1')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .build();

  return withRateLimitHeaders(
    withBodyLimit(
      SwaggerModule.createDocument(app, config, { extraModels: [ProblemDetailsResponse] }),
    ),
  );
}

// The parser of bodies answers before any controller, so no decorator of a route knows
// about it either: every route that takes a body may answer 413.
function withBodyLimit(document: OpenAPIObject): OpenAPIObject {
  for (const item of Object.values(document.paths)) {
    for (const method of HTTP_METHODS) {
      const operation = item[method];

      if (operation?.requestBody !== undefined) {
        operation.responses = { ...operation.responses, '413': problemResponse(413) };
      }
    }
  }

  return document;
}

// The request limit answers before any controller, so no decorator of a route knows
// about it. Every response under the prefix of the API gets the three headers here,
// described once in the components of the document.
function withRateLimitHeaders(document: OpenAPIObject): OpenAPIObject {
  const references = Object.fromEntries(
    Object.keys(RATE_LIMIT_HEADERS).map((name) => [name, { $ref: `#/components/headers/${name}` }]),
  );

  for (const [path, item] of Object.entries(document.paths)) {
    if (!path.startsWith(`/${API_PREFIX}/`)) {
      continue;
    }

    for (const method of HTTP_METHODS) {
      for (const response of Object.values(item[method]?.responses ?? {})) {
        if (response !== undefined && !('$ref' in response)) {
          response.headers = { ...response.headers, ...references };
        }
      }
    }
  }

  document.components = {
    ...document.components,
    headers: { ...document.components?.headers, ...RATE_LIMIT_HEADERS },
  };

  return document;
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
