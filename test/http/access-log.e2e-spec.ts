import { Body, Controller, Get, type LoggerService, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import type { AppConfig } from '../../src/config/app-config';
import { configureApp } from '../../src/configure-app';
import { JwtAccessTokenIssuer } from '../../src/modules/iam/infrastructure/jwt-access-token-issuer';
import { Public } from '../../src/shared/infrastructure/http/public.decorator';
import {
  REQUEST_LIMITS,
  type RequestLimits,
} from '../../src/shared/infrastructure/http/request-limit.middleware';
import { TEST_JWT_SECRET, testAppConfig } from '../test-app-config';

const ANA_ID = '0197a000-0000-7000-8000-00000000000a';
const ADMIN_ID = '0197a000-0000-7000-8000-0000000000ad';
const ACME_ID = '0197a000-0000-7000-8000-0000000000c1';
// The address of the test client, which the machine may write in either family.
const LOCALHOST = expect.stringMatching(/^(::ffff:)?127\.0\.0\.1$|^::1$/) as string;

class SecretBody {
  @IsString()
  password!: string;
}

// Routes that exist only in this test.
@Controller('probe')
class ProbeController {
  @Public()
  @Get()
  probe(): { ok: boolean } {
    return { ok: true };
  }

  @Get('private')
  privately(): { ok: boolean } {
    return { ok: true };
  }

  @Public()
  @Post()
  keep(@Body() body: SecretBody): { length: number } {
    return { length: body.password.length };
  }

  @Public()
  @Get('crash')
  crash(): never {
    throw new Error('connection to 10.0.0.5 refused');
  }
}

interface Entry {
  level: 'log' | 'warn' | 'error';
  context: unknown;
  message: unknown;
}

// Keeps what the application logs, in place of writing it.
class RecordingLogger implements LoggerService {
  readonly entries: Entry[] = [];

  log(message: unknown, ...optional: unknown[]): void {
    this.entries.push({ level: 'log', context: optional.at(-1), message });
  }

  warn(message: unknown, ...optional: unknown[]): void {
    this.entries.push({ level: 'warn', context: optional.at(-1), message });
  }

  error(message: unknown, ...optional: unknown[]): void {
    this.entries.push({ level: 'error', context: optional.at(-1), message });
  }
}

describe('Access log', () => {
  const apps: NestExpressApplication[] = [];
  const issuer = new JwtAccessTokenIssuer(new JwtService({ secret: TEST_JWT_SECRET }));
  let app: NestExpressApplication;
  let logger: RecordingLogger;

  const start = async (
    config: Partial<AppConfig> = {},
    limits: RequestLimits = REQUEST_LIMITS,
  ): Promise<NestExpressApplication> => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig(config))],
      controllers: [ProbeController],
    }).compile();

    const created = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(created, limits);
    await created.init();
    apps.push(created);

    return created;
  };

  // The entries about requests: what Nest itself logs as it starts is not the subject.
  const requests = (): Entry[] => logger.entries.filter(({ context }) => context === 'Http');
  const faults = (): Entry[] =>
    logger.entries.filter(({ context }) => context === 'ProblemDetailsFilter');

  const tokenOfAna = (): Promise<string> =>
    issuer.issue({ userId: ANA_ID, role: 'EMPLOYEE', companyId: ACME_ID });

  beforeAll(async () => {
    app = await start();
  });

  beforeEach(() => {
    // The logger of Nest is one for the whole process: the last app to take one wins.
    logger = new RecordingLogger();
    app.useLogger(logger);
  });

  afterAll(async () => {
    await Promise.all(apps.map((each) => each.close()));
  });

  it('writes one entry for each request, once it is answered', async () => {
    await request(app.getHttpServer()).get('/api/v1/probe').set('X-Request-Id', 'trace-1');
    await request(app.getHttpServer()).get('/health').set('X-Request-Id', 'trace-2');

    expect(requests()).toEqual([
      {
        level: 'log',
        context: 'Http',
        message: {
          traceId: 'trace-1',
          method: 'GET',
          path: '/api/v1/probe',
          status: 200,
          durationMs: expect.any(Number) as number,
          ip: LOCALHOST,
          userId: null,
          companyId: null,
        },
      },
      {
        level: 'log',
        context: 'Http',
        message: expect.objectContaining({
          traceId: 'trace-2',
          path: '/health',
          status: 200,
        }) as object,
      },
    ]);
  });

  it('says how long the request took, in whole milliseconds', async () => {
    await request(app.getHttpServer()).get('/api/v1/probe');

    const [{ message } = { message: {} }] = requests();
    const { durationMs } = message as { durationMs: number };

    expect(Number.isInteger(durationMs)).toBe(true);
    expect(durationMs).toBeGreaterThanOrEqual(0);
    expect(durationMs).toBeLessThan(5_000);
  });

  it('uses the request id the response carries, so a client can quote it', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/probe');

    expect(requests()).toEqual([
      expect.objectContaining({
        message: expect.objectContaining({ traceId: response.headers['x-request-id'] }) as object,
      }),
    ]);
  });

  it('names the user and the company of a valid access token', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/probe/private')
      .auth(await tokenOfAna(), { type: 'bearer' });

    expect(requests()).toEqual([
      expect.objectContaining({
        level: 'log',
        message: expect.objectContaining({
          status: 200,
          userId: ANA_ID,
          companyId: ACME_ID,
        }) as object,
      }),
    ]);
  });

  it('names the BUILDING_ADMIN, who has no company', async () => {
    const token = await issuer.issue({ userId: ADMIN_ID, role: 'BUILDING_ADMIN', companyId: null });

    await request(app.getHttpServer()).get('/api/v1/probe/private').auth(token, { type: 'bearer' });

    expect(requests()).toEqual([
      expect.objectContaining({
        message: expect.objectContaining({ userId: ADMIN_ID, companyId: null }) as object,
      }),
    ]);
  });

  it('names the user on a public route too, when a valid token came with the request', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/probe')
      .auth(await tokenOfAna(), { type: 'bearer' });

    expect(requests()).toEqual([
      expect.objectContaining({
        message: expect.objectContaining({ userId: ANA_ID, companyId: ACME_ID }) as object,
      }),
    ]);
  });

  it('writes a request the API refused as a warning, with nobody named for a token that proves nothing', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/probe/private')
      .auth('not-a-token', { type: 'bearer' });

    expect(requests()).toEqual([
      {
        level: 'warn',
        context: 'Http',
        message: expect.objectContaining({ status: 401, userId: null, companyId: null }) as object,
      },
    ]);
  });

  it('names the user whose request went over the limit', async () => {
    const strict = await start({}, { ...REQUEST_LIMITS, perUser: 1 });
    strict.useLogger(logger);
    const token = await tokenOfAna();
    await request(strict.getHttpServer()).get('/api/v1/probe').auth(token, { type: 'bearer' });

    await request(strict.getHttpServer()).get('/api/v1/probe').auth(token, { type: 'bearer' });

    expect(requests().at(-1)).toEqual({
      level: 'warn',
      context: 'Http',
      message: expect.objectContaining({
        status: 429,
        userId: ANA_ID,
        companyId: ACME_ID,
      }) as object,
    });
  });

  it('writes the address the proxy saw, not the one a caller claims', async () => {
    const behindProxy = await start({ trustProxyHops: 1 });
    behindProxy.useLogger(logger);

    await request(behindProxy.getHttpServer())
      .get('/api/v1/probe')
      .set('X-Forwarded-For', '198.51.100.9, 203.0.113.7');

    expect(requests()).toEqual([
      expect.objectContaining({
        message: expect.objectContaining({ ip: '203.0.113.7' }) as object,
      }),
    ]);
  });

  it('never writes the query string, a header, a token or the body of a request', async () => {
    const token = await tokenOfAna();

    await request(app.getHttpServer())
      .post('/api/v1/probe?email=ana.acme@example.com&token=rt_secret')
      .auth(token, { type: 'bearer' })
      .set('Cookie', 'session=cookie-secret')
      .send({ password: 'correct horse battery staple' });
    await request(app.getHttpServer())
      .post('/api/v1/probe?email=ana.acme@example.com')
      .send({ password: 12345, note: 'body-secret' });

    const written = JSON.stringify(logger.entries);

    expect(requests().map(({ message }) => message)).toEqual([
      expect.objectContaining({ path: '/api/v1/probe', status: 201 }),
      expect.objectContaining({ path: '/api/v1/probe', status: 400 }),
    ]);
    expect(requests().map(({ message }) => Object.keys(message as object))).toEqual([
      ['traceId', 'method', 'path', 'status', 'durationMs', 'ip', 'userId', 'companyId'],
      ['traceId', 'method', 'path', 'status', 'durationMs', 'ip', 'userId', 'companyId'],
    ]);
    expect(written).not.toContain('ana.acme@example.com');
    expect(written).not.toContain('rt_secret');
    expect(written).not.toContain(token);
    expect(written).not.toContain('cookie-secret');
    expect(written).not.toContain('correct horse');
    expect(written).not.toContain('body-secret');
  });

  it('writes a fault of the server with its error, which the client never sees', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/probe/crash?debug=true')
      .set('X-Request-Id', 'trace-9');

    expect(response.status).toBe(500);
    expect(response.text).not.toContain('10.0.0.5');
    expect(faults()).toEqual([
      {
        level: 'error',
        context: 'ProblemDetailsFilter',
        message: {
          traceId: 'trace-9',
          method: 'GET',
          path: '/api/v1/probe/crash',
          status: 500,
          ip: LOCALHOST,
          userId: null,
          companyId: null,
          error: expect.objectContaining({ message: 'connection to 10.0.0.5 refused' }) as Error,
        },
      },
    ]);
    expect(requests()).toEqual([
      {
        level: 'error',
        context: 'Http',
        message: expect.objectContaining({ traceId: 'trace-9', status: 500 }) as object,
      },
    ]);
  });

  it('writes no error for a request the API refused: that is the fault of nobody here', async () => {
    await request(app.getHttpServer()).get('/api/v1/probe/private');
    await request(app.getHttpServer()).get('/api/v1/nowhere');

    expect(faults()).toEqual([]);
    expect(requests().map(({ level }) => level)).toEqual(['warn', 'warn']);
  });
});
