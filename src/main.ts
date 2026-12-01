import 'reflect-metadata';

import { existsSync } from 'node:fs';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { loadAppConfig } from './config/app-config';
import { configureApp } from './configure-app';

async function bootstrap(): Promise<void> {
  // Locally the values come from .env; in production they are already in the environment.
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  const config = loadAppConfig(process.env);
  const app = await NestFactory.create(AppModule.register(config));
  configureApp(app);

  await app.listen(config.port);
}

void bootstrap();
