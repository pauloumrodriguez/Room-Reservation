import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ApiProperty, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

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
  @ApiProblems(400, 429)
  list(): void {
    return undefined;
  }

  @Get('mixed')
  @ApiPageResponse(ThingResponse, ThingSummaryResponse)
  mixed(): void {
    return undefined;
  }
}

describe('OpenAPI decorators', () => {
  let app: INestApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ThingsController],
    }).compile();

    app = moduleRef.createNestApplication();
    document = buildOpenApiDocument(app);
  });

  afterAll(async () => {
    await app.close();
  });

  const responsesOf = (path: string): Record<string, unknown> =>
    document.paths[path]?.get?.responses ?? {};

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
      expect(responsesOf('/things')['400']).toEqual({
        description: expect.stringContaining('badly written') as string,
        content: {
          'application/problem+json': {
            schema: { $ref: '#/components/schemas/ProblemDetails' },
          },
        },
      });
    });

    it.each(['429', '503'])('tells when to try again on %s', (status) => {
      expect(responsesOf('/things')[status]).toMatchObject({
        headers: { 'Retry-After': { schema: { type: 'integer' } } },
      });
    });

    it('documents 503 on every route, which none has to ask for', () => {
      expect(responsesOf('/things')['503']).toMatchObject({
        description: expect.stringContaining('busy') as string,
        content: {
          'application/problem+json': {
            schema: { $ref: '#/components/schemas/ProblemDetails' },
          },
        },
      });
      expect(Object.keys(responsesOf('/things')).sort()).toEqual(['200', '400', '429', '503']);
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
