import 'reflect-metadata';

import { existsSync } from 'node:fs';

import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { loadAppConfig } from './config/app-config';
import { configureApp } from './configure-app';
import { DatabaseRoleCheck } from './shared/infrastructure/database/database-role-check';
import { DatabaseSessionCheck } from './shared/infrastructure/database/database-session-check';
import { JsonLogger } from './shared/infrastructure/logging/json-logger';

async function bootstrap(): Promise<void> {
  const config = loadAppConfig(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config));
  configureApp(app);

  // Before the first request: the API refuses to serve as a role that can step around
  // Row-Level Security, such as the superuser of a development database, and in a session
  // that lost the time zone or the timeouts its pool asks for.
  await app.get(DatabaseRoleCheck).verify();
  await app.get(DatabaseSessionCheck).verify();
  await app.listen(config.port);
}

// Locally the values come from .env; in production they are already in the environment.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

// Before Nest writes its first entry. In production each entry of the log is one line of
// JSON, which Cloud Logging reads field by field. Anywhere else the console of Nest
// stays, with each object in one line.
Logger.overrideLogger(
  process.env.NODE_ENV === 'production' ? new JsonLogger() : new ConsoleLogger({ compact: true }),
);

bootstrap().catch((error: unknown) => {
  // The reason the API did not start is an entry of the log too, not loose lines of text.
  new Logger('Bootstrap').error(error);
  process.exit(1);
});
