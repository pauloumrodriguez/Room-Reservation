import { Body, Controller, Get, type INestApplication, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiProperty,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import { API_PREFIX } from '../api-prefix';
import { ApiPageResponse } from './api-page-response.decorator';
import { ApiProblems } from './api-problems.decorator';
import { buildOpenApiDocument } from './openapi-document';

class ThingResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;
}

class ThingSummaryResponse {
  @ApiProperty()
  name!: string;
}

@Controller('things')
class ThingsController {
  @Get()
  @ApiPageResponse(ThingResponse)
  @ApiProblems(400)
  list(): void {
    return undefined;
  }

  @Get('mixed')
  @ApiPageResponse(ThingResponse, ThingSummaryResponse)
  @ApiProblems(429)
  mixed(): void {
    return undefined;
  }

  @Post()
  @ApiCreatedResponse({ type: ThingSummaryResponse })
  @ApiProblems(400, 401)
  create(@Body() thing: ThingSummaryResponse): ThingSummaryResponse {
    return thing;
  }
}

// Outside the prefix of the API, as /health is.
@Controller('status')
class StatusController {
  @Get()
  @ApiOkResponse({ type: ThingSummaryResponse })
  read(): void {
    return undefined;
  }
}

describe('OpenAPI decorators', () => {
  let app: INestApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ThingsController, StatusController],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix(API_PREFIX, { exclude: ['status'] });
    document = buildOpenApiDocument(app);
  });

  afterAll(async () => {
    await app.close();
  });

  const responsesOf = (path: string, method: 'get' | 'post' = 'get'): Record<string, unknown> =>
    document.paths[path === '/status' ? path : `/${API_PREFIX}${path}`]?.[method]?.responses ?? {};

  describe('buildOpenApiDocument', () => {
    it('names the API and its version', () => {
      expect(document.info.title).toBe('Room Reservation API');
      expect(document.info.version).toBe('1');
    });

    it('declares the access token as a bearer JWT', () => {
      expect(document.components?.securitySchemes?.bearer).toEqual({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      });
    });

    it('gives every response under the prefix of the API the three RateLimit headers', () => {
      const headers = {
        'RateLimit-Limit': { $ref: '#/components/headers/RateLimit-Limit' },
        'RateLimit-Remaining': { $ref: '#/components/headers/RateLimit-Remaining' },
        'RateLimit-Reset': { $ref: '#/components/headers/RateLimit-Reset' },
      };

      expect(responsesOf('/things')).toMatchObject({
        '200': { headers },
        '400': { headers },
        '429': { headers },
        '503': { headers },
      });
      expect(responsesOf('/things/mixed')).toMatchObject({ '200': { headers } });
    });

    it('keeps the headers a response already had', () => {
      expect(responsesOf('/things')['429']).toMatchObject({
        headers: {
          'Retry-After': { schema: { type: 'integer' } },
          'RateLimit-Reset': { $ref: '#/components/headers/RateLimit-Reset' },
        },
      });
    });

    it('describes the RateLimit headers once, as integers no response comes without', () => {
      expect(document.components?.headers).toEqual({
        'RateLimit-Limit': {
          description: expect.stringContaining('120') as string,
          required: true,
          schema: { type: 'integer' },
        },
        'RateLimit-Remaining': {
          description: expect.any(String) as string,
          required: true,
          schema: { type: 'integer' },
        },
        'RateLimit-Reset': {
          description: expect.stringContaining('Seconds') as string,
          required: true,
          schema: { type: 'integer' },
        },
      });
    });

    it('documents 413 on a route that takes a body, which no route has to ask for', () => {
      expect(responsesOf('/things', 'post')['413']).toEqual({
        description: 'The body of the request is larger than 64 KB.',
        content: {
          'application/problem+json': {
            schema: { $ref: '#/components/schemas/ProblemDetails' },
          },
        },
        headers: {
          'RateLimit-Limit': { $ref: '#/components/headers/RateLimit-Limit' },
          'RateLimit-Remaining': { $ref: '#/components/headers/RateLimit-Remaining' },
          'RateLimit-Reset': { $ref: '#/components/headers/RateLimit-Reset' },
        },
      });
      expect(Object.keys(responsesOf('/things', 'post')).sort()).toEqual([
        '201',
        '400',
        '401',
        '413',
        '429',
        '503',
      ]);
    });

    it('documents no 413 on a route that takes no body', () => {
      expect(responsesOf('/things')).not.toHaveProperty('413');
      expect(responsesOf('/status')).not.toHaveProperty('413');
    });

    it('leaves the routes outside the prefix as they are', () => {
      expect(responsesOf('/status')['200']).not.toHaveProperty('headers');
    });

    it('describes problem details once, as RFC 9457 with the code and the traceId', () => {
      expect(document.components?.schemas?.ProblemDetails).toMatchObject({
        type: 'object',
        required: ['type', 'title', 'status', 'code', 'detail', 'instance', 'traceId'],
        properties: {
          status: { type: 'integer' },
          code: { type: 'string' },
          errors: { type: 'array', items: { $ref: '#/components/schemas/FieldError' } },
        },
      });
      expect(document.components?.schemas?.FieldError).toMatchObject({
        required: ['code', 'message'],
      });
    });
  });

  describe('ApiProblems', () => {
    it('documents each status as application/problem+json', () => {
      expect(responsesOf('/things')['400']).toMatchObject({
        description: expect.stringContaining('badly written') as string,
        content: {
          'application/problem+json': {
            schema: { $ref: '#/components/schemas/ProblemDetails' },
          },
        },
      });
    });

    it.each(['429', '503'])('tells when to try again on %s, always', (status) => {
      expect(responsesOf('/things')[status]).toMatchObject({
        headers: { 'Retry-After': { required: true, schema: { type: 'integer' } } },
      });
    });

    it('tells how to authenticate on 401, always', () => {
      expect(responsesOf('/things', 'post')['401']).toMatchObject({
        headers: {
          'WWW-Authenticate': {
            description: expect.stringContaining('Bearer') as string,
            required: true,
            schema: { type: 'string' },
          },
        },
      });
      expect(responsesOf('/things')['400']).not.toHaveProperty('headers.WWW-Authenticate');
    });

    it.each([
      ['429', 'Too many requests'],
      ['503', 'busy'],
    ])('documents %s on every route, which none has to ask for', (status, meaning) => {
      expect(responsesOf('/things')[status]).toMatchObject({
        description: expect.stringContaining(meaning) as string,
        content: {
          'application/problem+json': {
            schema: { $ref: '#/components/schemas/ProblemDetails' },
          },
        },
      });
      expect(Object.keys(responsesOf('/things')).sort()).toEqual(['200', '400', '429', '503']);
    });

    it('documents once a status that a route asks for and every route already has', () => {
      expect(Object.keys(responsesOf('/things/mixed')).sort()).toEqual(['200', '429', '503']);
    });
  });

  describe('ApiPageResponse', () => {
    it('documents a page of one kind of item, with the cursor of the next one', () => {
      expect(responsesOf('/things')['200']).toMatchObject({
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['data', 'nextCursor'],
              properties: {
                data: { type: 'array', items: { $ref: '#/components/schemas/ThingResponse' } },
                nextCursor: { type: 'string', nullable: true },
              },
            },
          },
        },
      });
    });

    it('accepts items of any of the kinds given', () => {
      expect(responsesOf('/things/mixed')['200']).toMatchObject({
        content: {
          'application/json': {
            schema: {
              properties: {
                data: {
                  items: {
                    anyOf: [
                      { $ref: '#/components/schemas/ThingResponse' },
                      { $ref: '#/components/schemas/ThingSummaryResponse' },
                    ],
                  },
                },
              },
            },
          },
        },
      });
    });
  });
});
