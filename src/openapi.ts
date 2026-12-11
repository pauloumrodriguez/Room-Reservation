import 'reflect-metadata';

import { writeFileSync } from 'node:fs';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { buildOpenApiDocument } from './shared/infrastructure/http/openapi/openapi-document';

const OUTPUT = 'docs/openapi.json';

// npm run openapi. Writes the OpenAPI document of the routes to docs/openapi.json, which
// test/openapi.e2e-spec.ts compares with the code. The app is built but never started:
// the document comes from the decorators, so the database is never reached.
async function generate(): Promise<void> {
  Logger.overrideLogger(false);

  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register({
      port: 0,
      databaseUrl: 'postgresql://unused:unused@localhost:1/unused',
      jwtSecret: 'only-used-to-build-the-openapi-document',
      trustProxyHops: 0,
      corsAllowedOrigins: [],
    }),
  );

  configureApp(app);
  writeFileSync(OUTPUT, `${JSON.stringify(buildOpenApiDocument(app), null, 2)}\n`);
  await app.close();
}

void generate();
