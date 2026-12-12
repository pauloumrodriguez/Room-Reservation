import { readFileSync } from 'node:fs';

import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { buildOpenApiDocument } from '../src/shared/infrastructure/http/openapi/openapi-document';
import { testAppConfig } from './test-app-config';

// Every route of the API with the error statuses that the tables of docs/03 give it.
// A route added to a controller without being added here, or documented with other
// statuses, fails this test.
const ERRORS_BY_OPERATION: Readonly<Record<string, readonly number[]>> = {
  'GET /health': [],

  'POST /api/v1/auth/login': [400, 401, 429],
  'POST /api/v1/auth/refresh': [400, 401],
  'POST /api/v1/auth/logout': [400, 401],
  'GET /api/v1/me': [400, 401],
  'POST /api/v1/companies': [400, 401, 403, 409],
  'GET /api/v1/companies': [400, 401, 403],
  'GET /api/v1/companies/{companyId}': [400, 401, 403, 404],
  'DELETE /api/v1/companies/{companyId}': [400, 401, 403, 404],
  'POST /api/v1/companies/{companyId}/users': [400, 401, 403, 404, 409, 422],
  'GET /api/v1/companies/{companyId}/users': [400, 401, 404],
  'DELETE /api/v1/companies/{companyId}/users/{userId}': [400, 401, 403, 404, 422],

  'POST /api/v1/rooms': [400, 401, 403, 409, 422],
  'GET /api/v1/rooms': [400, 401],
  'GET /api/v1/rooms/{roomId}': [400, 401, 404],
  'PATCH /api/v1/rooms/{roomId}': [400, 401, 403, 404, 409, 422],
  'POST /api/v1/rooms/{roomId}/deactivate': [400, 401, 403, 404, 409],
  'POST /api/v1/rooms/{roomId}/activate': [400, 401, 403, 404],
  'GET /api/v1/availability': [400, 401, 404],

  'POST /api/v1/bookings': [400, 401, 403, 404, 409, 422],
  'GET /api/v1/bookings': [400, 401, 403],
  'GET /api/v1/bookings/{bookingId}': [400, 401, 403, 404],
  'PATCH /api/v1/bookings/{bookingId}': [400, 401, 403, 404, 409, 412, 422, 428],
  'POST /api/v1/bookings/{bookingId}/cancel': [400, 401, 403, 404, 409, 412, 428],
};

// What docs/03 gives to every route of /api/v1 at once, instead of repeating it in each
// row of its tables: they all count against the request limit, and they all reach the
// database, which may take too long.
const ERRORS_OF_EVERY_API_ROUTE = [429, 503];

// The routes that take a body. Each may also answer 413, which the parser of bodies
// gives before the route runs.
const OPERATIONS_WITH_A_BODY = [
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/logout',
  'POST /api/v1/companies',
  'POST /api/v1/companies/{companyId}/users',
  'POST /api/v1/rooms',
  'PATCH /api/v1/rooms/{roomId}',
  'POST /api/v1/bookings',
  'PATCH /api/v1/bookings/{bookingId}',
];

const RATE_LIMIT_HEADERS = ['RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset'];

const PUBLIC_OPERATIONS = ['GET /health', 'POST /api/v1/auth/login', 'POST /api/v1/auth/refresh'];

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

interface Operation {
  key: string;
  summary?: string;
  requestBody?: unknown;
  security?: unknown[];
  responses: Record<
    string,
    { content?: Record<string, { schema?: { $ref?: string } }>; headers?: Record<string, unknown> }
  >;
}

function operationsOf(document: OpenAPIObject): Operation[] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    HTTP_METHODS.flatMap((method) => {
      const operation = item[method];

      return operation === undefined
        ? []
        : [{ ...(operation as Omit<Operation, 'key'>), key: `${method.toUpperCase()} ${path}` }];
    }),
  );
}

function statusesOf(operation: Operation): number[] {
  return Object.keys(operation.responses)
    .map(Number)
    .sort((a, b) => a - b);
}

describe('OpenAPI document', () => {
  let app: NestExpressApplication;
  let document: OpenAPIObject;
  let operations: Operation[];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      // The document comes from the routes alone: the database is never reached.
      imports: [AppModule.register(testAppConfig())],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    document = buildOpenApiDocument(app);
    operations = operationsOf(document);
  });

  afterAll(async () => {
    await app.close();
  });

  it('describes every route of the API and nothing else', () => {
    expect(operations.map((operation) => operation.key).sort()).toEqual(
      Object.keys(ERRORS_BY_OPERATION).sort(),
    );
  });

  it.each(Object.entries(ERRORS_BY_OPERATION))(
    '%s documents the errors of docs/03',
    (key, errors) => {
      const operation = operations.find((candidate) => candidate.key === key);

      expect(
        statusesOf(operation ?? { key, responses: {} }).filter((status) => status >= 400),
      ).toEqual(
        key.includes(' /api/v1/')
          ? [
              ...new Set([
                ...errors,
                ...ERRORS_OF_EVERY_API_ROUTE,
                ...(OPERATIONS_WITH_A_BODY.includes(key) ? [413] : []),
              ]),
            ].sort((a, b) => a - b)
          : errors,
      );
    },
  );

  it('knows which routes take a body: they are the ones that may answer 413', () => {
    const withBody = operations.filter((operation) => operation.requestBody !== undefined);

    expect(withBody.map((operation) => operation.key).sort()).toEqual(
      [...OPERATIONS_WITH_A_BODY].sort(),
    );
  });

  it('tells how to authenticate in every 401', () => {
    const refusals = operations.filter((operation) => operation.responses['401'] !== undefined);

    expect(refusals.length).toBeGreaterThan(20);

    for (const operation of refusals) {
      expect({
        key: operation.key,
        header: operation.responses['401']?.headers?.['WWW-Authenticate'],
      }).toMatchObject({
        key: operation.key,
        header: { required: true, schema: { type: 'string' } },
      });
    }
  });

  it('gives the RateLimit headers to every response of /api/v1, and to no other', () => {
    for (const operation of operations) {
      for (const [status, response] of Object.entries(operation.responses)) {
        expect({
          key: operation.key,
          status,
          headers: RATE_LIMIT_HEADERS.filter((name) => response.headers?.[name] !== undefined),
        }).toEqual({
          key: operation.key,
          status,
          headers: operation.key.includes(' /api/v1/') ? RATE_LIMIT_HEADERS : [],
        });
      }
    }
  });

  it('gives every operation a summary and exactly one success response', () => {
    const withoutSummary = operations.filter((operation) => (operation.summary ?? '') === '');
    const withoutOneSuccess = operations.filter(
      (operation) => statusesOf(operation).filter((status) => status < 300).length !== 1,
    );

    expect(withoutSummary.map((operation) => operation.key)).toEqual([]);
    expect(withoutOneSuccess.map((operation) => operation.key)).toEqual([]);
  });

  it('describes every error as problem details', () => {
    for (const operation of operations) {
      for (const status of statusesOf(operation).filter((code) => code >= 400)) {
        expect({
          key: operation.key,
          status,
          schema:
            operation.responses[String(status)]?.content?.['application/problem+json']?.schema,
        }).toEqual({
          key: operation.key,
          status,
          schema: { $ref: '#/components/schemas/ProblemDetails' },
        });
      }
    }
  });

  it('asks for the access token on every route but the public ones', () => {
    const open = operations
      .filter((operation) => operation.security === undefined)
      .map((operation) => operation.key);
    const closed = operations.filter((operation) => operation.security !== undefined);

    expect(open.sort()).toEqual([...PUBLIC_OPERATIONS].sort());

    for (const operation of closed) {
      expect({ key: operation.key, security: operation.security }).toEqual({
        key: operation.key,
        security: [{ bearer: [] }],
      });
    }
  });

  it('matches docs/openapi.json; after changing a route, run npm run openapi', () => {
    const committed = JSON.parse(readFileSync('docs/openapi.json', 'utf8')) as unknown;

    expect(committed).toEqual(JSON.parse(JSON.stringify(document)));
  });

  it('serves the document at /docs/openapi.json, without an access token', async () => {
    const response = await request(app.getHttpServer()).get('/docs/openapi.json');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(response.body).toEqual(JSON.parse(JSON.stringify(document)));
  });

  it('serves Swagger UI at /docs, without an access token', async () => {
    const response = await request(app.getHttpServer()).get('/docs');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.text).toContain('swagger-ui');
  });
});
