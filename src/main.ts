import 'reflect-metadata';

import { existsSync } from 'node:fs';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { loadAppConfig } from './config/app-config';
import { configureApp } from './configure-app';
import { DatabaseRoleCheck } from './shared/infrastructure/database/database-role-check';
import { DatabaseSessionCheck } from './shared/infrastructure/database/database-session-check';

async function bootstrap(): Promise<void> {
  // Locally the values come from .env; in production they are already in the environment.
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }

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

void bootstrap();
