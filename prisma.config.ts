import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma does not read .env by itself. Locally the values come from .env;
// in CI and production they are already in the environment.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // process.env instead of env() from prisma/config, which throws when the variable
    // is missing: prisma generate runs on npm install and does not need a database.
    url: process.env.MIGRATION_DATABASE_URL,
  },
});
