import { Body, Controller, Get, Post, ServiceUnavailableException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsEmail, IsString, MinLength } from 'class-validator';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { BookingConflictError } from '../../src/modules/booking/domain/errors/booking-conflict.error';
import { BookingTooShortError } from '../../src/modules/booking/domain/errors/booking-too-short.error';
import { RoomInactiveError } from '../../src/modules/booking/domain/errors/room-inactive.error';
import { InvalidCredentialsError } from '../../src/modules/iam/domain/errors/invalid-credentials.error';
import { TooManyAttemptsError } from '../../src/modules/iam/domain/errors/too-many-attempts.error';
import { RuleViolationsError } from '../../src/shared/domain/rule-violations-error';
import { Public } from '../../src/shared/infrastructure/http/public.decorator';
import { testAppConfig } from '../test-app-config';

class SignUpBody {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(3)
  name!: string;
}

// A controller that exists only in this test, to exercise the HTTP conventions.
@Public()
@Controller('conventions')
class ConventionsController {
  @Post()
  signUp(@Body() body: SignUpBody): SignUpBody {
    return body;
  }

  @Get('conflict')
  conflict(): never {
    throw new BookingConflictError();
  }

  @Get('rules')
  rules(): never {
    throw new RuleViolationsError([new BookingTooShortError(), new RoomInactiveError()]);
  }

  @Get('throttled')
  throttled(): never {
    throw new TooManyAttemptsError(90);
  }

  @Get('crash')
  crash(): never {
    throw new Error('connection to 10.0.0.5 refused');
  }

  @Get('down')
  down(): never {
    throw new ServiceUnavailableException('replica 10.0.0.7 is down');
  }

  @Get('credentials')
  credentials(): never {
    throw new InvalidCredentialsError();
  }
}

describe('Error responses (RFC 9457) and request validation', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig())],
      controllers: [ConventionsController],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('errors', () => {
    it('answers a domain error with the fields of the contract', async () => {
      const response = await request(app.getHttpServer()).get(
        '/api/v1/conventions/conflict?page=2',
      );

      expect(response.status).toBe(409);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toEqual({
        type: 'https://docs.room-booking.dev/errors/booking-conflict',
        title: 'Booking conflict',
        status: 409,
        code: 'BOOKING_CONFLICT',
        detail: new BookingConflictError().message,
        instance: '/api/v1/conventions/conflict',
        traceId: response.headers['x-request-id'],
      });
    });

    it('lists every broken rule of a 422', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/conventions/rules');

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({
        code: 'RULE_VIOLATIONS',
        errors: [{ code: 'BOOKING_TOO_SHORT' }, { code: 'ROOM_INACTIVE' }],
      });
    });

    it('says in Retry-After how many seconds to wait', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/conventions/throttled');

      expect(response.status).toBe(429);
      expect(response.headers['retry-after']).toBe('90');
      expect(response.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
      expect(response.body).not.toHaveProperty('headers');
    });

    it('does not reveal what went wrong in an unexpected error', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/conventions/crash');

      expect(response.status).toBe(500);
      expect(response.body).toMatchObject({ code: 'INTERNAL_ERROR' });
      expect(response.text).not.toContain('10.0.0.5');
    });

    it('keeps the status of a server fault the framework threw, and not its message', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/conventions/down');

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        detail: 'An unexpected error occurred.',
      });
      expect(response.text).not.toContain('10.0.0.7');
    });

    it.each([
      ['a route that demands a caller and got none', '/api/v1/me', 'UNAUTHENTICATED'],
      ['credentials that are wrong', '/api/v1/conventions/credentials', 'INVALID_CREDENTIALS'],
    ])('tells how to authenticate in the 401 of %s', async (_case, path, code) => {
      const response = await request(app.getHttpServer()).get(path);

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
      expect(response.body).toMatchObject({ code });
      expect(response.body).not.toHaveProperty('headers');
    });

    it('sends no WWW-Authenticate with any other refusal', async () => {
      const conflict = await request(app.getHttpServer()).get('/api/v1/conventions/conflict');
      const missing = await request(app.getHttpServer()).get('/api/v1/nowhere');

      expect(conflict.headers).not.toHaveProperty('www-authenticate');
      expect(missing.headers).not.toHaveProperty('www-authenticate');
    });

    it('answers an unknown route in the same format', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/nowhere');

      expect(response.status).toBe(404);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({ code: 'NOT_FOUND', instance: '/api/v1/nowhere' });
    });
  });

  describe('request validation', () => {
    it('accepts a valid body', async () => {
      const body = { email: 'ana@acme.com', name: 'Ana' };

      const response = await request(app.getHttpServer()).post('/api/v1/conventions').send(body);

      expect(response.status).toBe(201);
      expect(response.body).toEqual(body);
    });

    it('reports every invalid field at once', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/conventions')
        .send({ email: 'not-an-email', name: 'Al' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(response.body).toHaveProperty('errors', [
        { field: 'email', code: 'IS_EMAIL', message: expect.any(String) as string },
        { field: 'name', code: 'MIN_LENGTH', message: expect.any(String) as string },
      ]);
    });

    it('refuses fields the endpoint does not accept', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/conventions')
        .send({ email: 'ana@acme.com', name: 'Ana', role: 'BUILDING_ADMIN' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('errors', [
        { field: 'role', code: 'UNKNOWN_FIELD', message: expect.any(String) as string },
      ]);
    });

    it('answers a body that is not valid JSON with 400', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/conventions')
        .set('Content-Type', 'application/json')
        .send('{"email":');

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });
});
