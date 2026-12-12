import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';

import { Body, Controller, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { Public } from '../../src/shared/infrastructure/http/public.decorator';
import { testAppConfig } from '../test-app-config';

const LIMIT = 64 * 1024;
const ROUTE = '/api/v1/notes';

class NoteBody {
  @IsString()
  text!: string;
}

// A route that exists only in this test, to send bodies to.
@Public()
@Controller('notes')
class NotesController {
  @Post()
  write(@Body() body: NoteBody): { length: number } {
    return { length: body.text.length };
  }
}

// A JSON body of exactly that many bytes.
const bodyOf = (bytes: number): string => {
  const empty = JSON.stringify({ text: '' });

  return JSON.stringify({ text: 'a'.repeat(bytes - empty.length) });
};

describe('Request body', () => {
  let app: NestExpressApplication;

  const post = () => request(app.getHttpServer()).post(ROUTE);

  // The bytes as they are: the test client would write them again as JSON.
  const postCompressed = async (body: Buffer): Promise<number> => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${String(port)}${ROUTE}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
      body,
    });

    return response.status;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig())],
      controllers: [NotesController],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    configureApp(app);
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('size', () => {
    it('reads a body of exactly 64 KB', async () => {
      const response = await post().type('json').send(bodyOf(LIMIT));

      expect(response.status).toBe(201);
      expect(response.body).toEqual({ length: LIMIT - 11 });
    });

    it('refuses a body one byte over 64 KB with 413', async () => {
      const response = await post()
        .type('json')
        .send(bodyOf(LIMIT + 1));

      expect(response.status).toBe(413);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toEqual({
        type: 'https://docs.room-booking.dev/errors/payload-too-large',
        title: 'Payload too large',
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        detail: 'The body of the request is too large.',
        instance: ROUTE,
        traceId: response.headers['x-request-id'],
      });
    });

    it('counts the bytes, not the characters', async () => {
      const text = 'é'.repeat(LIMIT / 2);

      const response = await post().type('json').send(JSON.stringify({ text }));

      expect(text).toHaveLength(LIMIT / 2);
      expect(response.status).toBe(413);
    });

    it('counts a compressed body by what it holds, not by what travels', async () => {
      const small = gzipSync(bodyOf(1024));
      const large = gzipSync(bodyOf(LIMIT + 1));

      expect(large.length).toBeLessThan(1024);
      await expect(postCompressed(small)).resolves.toBe(201);
      await expect(postCompressed(large)).resolves.toBe(413);
    });
  });

  describe('shape', () => {
    it('refuses a body nested deeper than any route takes, before the validation follows it', async () => {
      const response = await post()
        .type('json')
        .send(`{"text":${'['.repeat(1500)}${']'.repeat(1500)}}`);

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'body', code: 'NESTED_TOO_DEEP' }],
      });
    });

    it('leaves a body nested within the limit to the validation of the route', async () => {
      const response = await post().send({ text: [[['deep enough']]] });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ errors: [{ field: 'text', code: 'IS_STRING' }] });
    });

    it('refuses the character U+0000 in the body, which the database stores in no text', async () => {
      const response = await post().send({ text: 'Acme\u0000Corp' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'body', code: 'NUL_CHARACTER' }],
      });
    });

    it('refuses the character U+0000 in the query string', async () => {
      const response = await post().query('search=Acme%00Corp').send({ text: 'hello' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'query', code: 'NUL_CHARACTER' }],
      });
    });
  });

  describe('format', () => {
    it('reads JSON', async () => {
      const response = await post().send({ text: 'hello' });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({ length: 5 });
    });

    it('answers a body it cannot read as it answers any other badly written request', async () => {
      const response = await post()
        .set('Content-Type', 'application/json')
        .set('Content-Encoding', 'gzip')
        .send('{"text":"not compressed at all"}');

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it.each([
      ['a form', 'application/x-www-form-urlencoded', 'text=hello'],
      ['plain text', 'text/plain', '{"text":"hello"}'],
    ])('does not read %s: the route sees no body at all', async (_case, contentType, body) => {
      const response = await post().set('Content-Type', contentType).send(body);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'text', code: 'IS_STRING' }],
      });
    });
  });
});
