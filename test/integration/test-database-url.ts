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
