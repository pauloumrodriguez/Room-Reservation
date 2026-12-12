import type { OpenAPIObject } from '@nestjs/swagger';

import { ResponseContract } from './response-contract';

const json = (ref: string): object => ({
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
});
const problem = {
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
};

const document: OpenAPIObject = {
  openapi: '3.0.0',
  info: { title: 'Things', version: '1' },
  paths: {
    '/health': { get: { responses: { '200': { description: '', ...json('Health') } } } },
    '/api/v1/things/{thingId}': {
      get: {
        responses: {
          '200': { description: '', ...json('Thing') },
          '404': { description: '', ...problem },
        },
      },
      delete: { responses: { '204': { description: '' } } },
    },
    '/api/v1/things': {
      post: {
        responses: {
          '201': {
            description: '',
            headers: {
              Location: { schema: { type: 'string' } },
              'RateLimit-Remaining': { $ref: '#/components/headers/RateLimit-Remaining' },
            },
          },
        },
      },
    },
    '/api/v1/things/mine': {
      get: { responses: { '200': { description: '', ...json('Health') } } },
    },
  },
  components: {
    headers: {
      'RateLimit-Remaining': { required: true, schema: { type: 'integer' } },
    },
    schemas: {
      Health: { type: 'object', required: ['status'], properties: { status: { type: 'string' } } },
      Owner: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
      Thing: {
        type: 'object',
        required: ['id', 'createdAt', 'owner'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          createdAt: { type: 'string', format: 'date-time' },
          owner: {
            type: 'object',
            nullable: true,
            allOf: [{ $ref: '#/components/schemas/Owner' }],
          },
        },
      },
      Problem: {
        type: 'object',
        required: ['code'],
        properties: { code: { type: 'string' } },
      },
    },
  },
};

const THING_ID = '01938f4e-8b6a-7c3d-9e2f-0a1b2c3d4e5f';
const thing = (owner: unknown): string =>
  JSON.stringify({ id: THING_ID, createdAt: '2026-12-01T12:00:00.000Z', owner });

describe('ResponseContract', () => {
  const contract = new ResponseContract(document);
  const JSON_TYPE = 'application/json; charset=utf-8';
  const PROBLEM_TYPE = 'application/problem+json; charset=utf-8';

  it('accepts a response that matches its schema', () => {
    expect(
      contract.check({
        method: 'GET',
        path: `/api/v1/things/${THING_ID}`,
        status: 200,
        contentType: JSON_TYPE,
        body: thing({ name: 'Ana' }),
      }),
    ).toEqual([]);
  });

  it('accepts null where the schema is nullable', () => {
    expect(
      contract.check({
        method: 'GET',
        path: `/api/v1/things/${THING_ID}`,
        status: 200,
        contentType: JSON_TYPE,
        body: thing(null),
      }),
    ).toEqual([]);
  });

  it('reads the path without its query string', () => {
    expect(
      contract.check({
        method: 'GET',
        path: '/health?verbose=true',
        status: 200,
        contentType: JSON_TYPE,
        body: '{"status":"ok"}',
      }),
    ).toEqual([]);
  });

  it('reports a body that does not match its schema, with the field', () => {
    expect(
      contract.check({
        method: 'GET',
        path: `/api/v1/things/${THING_ID}`,
        status: 200,
        contentType: JSON_TYPE,
        body: JSON.stringify({ id: 'not-a-uuid', createdAt: 'yesterday', owner: { name: 7 } }),
      }),
    ).toEqual([
      expect.stringMatching(
        /^GET \/api\/v1\/things\/\{thingId\} 200: \/id must match format "uuid"/,
      ),
      expect.stringMatching(/\/createdAt must match format "date-time"/),
      expect.stringMatching(/\/owner\/name must be string/),
    ]);
  });

  it('reports a status the operation does not document', () => {
    expect(
      contract.check({
        method: 'GET',
        path: `/api/v1/things/${THING_ID}`,
        status: 409,
        contentType: PROBLEM_TYPE,
        body: '{"code":"CONFLICT"}',
      }),
    ).toEqual(['GET /api/v1/things/{thingId} 409: status not documented']);
  });

  it('reports a content type other than the documented one', () => {
    expect(
      contract.check({
        method: 'GET',
        path: `/api/v1/things/${THING_ID}`,
        status: 404,
        contentType: JSON_TYPE,
        body: '{"code":"THING_NOT_FOUND"}',
      }),
    ).toEqual(['GET /api/v1/things/{thingId} 404: content type application/json not documented']);
  });

  it('reports a body on a status documented without one', () => {
    expect(
      contract.check({
        method: 'DELETE',
        path: `/api/v1/things/${THING_ID}`,
        status: 204,
        contentType: JSON_TYPE,
        body: '{}',
      }),
    ).toEqual(['DELETE /api/v1/things/{thingId} 204: body not documented']);
  });

  it('accepts no body where none is documented', () => {
    expect(
      contract.check({
        method: 'DELETE',
        path: `/api/v1/things/${THING_ID}`,
        status: 204,
        contentType: undefined,
        body: '',
      }),
    ).toEqual([]);
  });

  it('prefers the route with a fixed segment over the one with a parameter', () => {
    expect(
      contract.check({
        method: 'GET',
        path: '/api/v1/things/mine',
        status: 200,
        contentType: JSON_TYPE,
        body: '{"status":"ok"}',
      }),
    ).toEqual([]);
  });

  it('reports a route of the API that the document does not have', () => {
    expect(
      contract.check({
        method: 'POST',
        path: `/api/v1/things/${THING_ID}`,
        status: 201,
        contentType: JSON_TYPE,
        body: '{}',
      }),
    ).toEqual([`POST /api/v1/things/${THING_ID} 201: route not documented`]);
  });

  it('leaves out the 404 of a path no route has, which is the framework answering', () => {
    expect(
      contract.check({
        method: 'GET',
        path: '/api/v1/nothing-here',
        status: 404,
        contentType: PROBLEM_TYPE,
        body: '{"code":"NOT_FOUND"}',
      }),
    ).toEqual([]);
  });

  describe('with headers in the document', () => {
    const created = (headers: Record<string, string | number>): string[] =>
      contract.check({
        method: 'POST',
        path: '/api/v1/things',
        status: 201,
        contentType: undefined,
        body: '',
        headers,
      });

    it('accepts a response that carries every required header', () => {
      expect(created({ location: '/api/v1/things/1', 'ratelimit-remaining': 59 })).toEqual([]);
    });

    it('accepts a response without a header the document does not require', () => {
      expect(created({ 'ratelimit-remaining': '59' })).toEqual([]);
    });

    it('reports a required header that is missing', () => {
      expect(created({ location: '/api/v1/things/1' })).toEqual([
        'POST /api/v1/things 201: header RateLimit-Remaining is missing',
      ]);
    });

    it('reports a header that is not the integer the document says it is', () => {
      expect(created({ 'ratelimit-remaining': 'plenty' })).toEqual([
        'POST /api/v1/things 201: header RateLimit-Remaining is not an integer',
      ]);
    });

    it('reports the headers next to what is wrong with the body', () => {
      expect(
        contract.check({
          method: 'POST',
          path: '/api/v1/things',
          status: 201,
          contentType: JSON_TYPE,
          body: '{}',
          headers: {},
        }),
      ).toEqual([
        'POST /api/v1/things 201: header RateLimit-Remaining is missing',
        'POST /api/v1/things 201: body not documented',
      ]);
    });
  });

  it('leaves out what is not the API, such as Swagger UI', () => {
    expect(
      contract.check({
        method: 'GET',
        path: '/docs',
        status: 200,
        contentType: 'text/html',
        body: '<html></html>',
      }),
    ).toEqual([]);
  });
});
