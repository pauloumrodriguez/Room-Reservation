import { existsSync } from 'node:fs';

// The integration tests erase every table, so they refuse any database whose
// name does not end in _test. That keeps them away from the development data.
export function testDatabaseUrl(): string {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  const url = process.env.TEST_DATABASE_URL;

  if (url === undefined || url === '') {
    throw new Error('TEST_DATABASE_URL is not set. Copy it from .env.example to .env.');
  }

  if (!new URL(url).pathname.endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must point to a database whose name ends in _test.');
  }

  return url;
}

// The code under test signs in as the API does everywhere: as app_api, the login role
// with no privileges of its own. Its password comes from prisma/dev-roles.sql.
export function apiDatabaseUrl(): string {
  const url = new URL(testDatabaseUrl());

  url.username = 'app_api';
  url.password = 'app_api';

  return url.toString();
}
