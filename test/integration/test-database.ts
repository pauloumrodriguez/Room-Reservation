import type { PrismaClient } from '../../src/generated/prisma/client';
import {
  createPrismaClient,
  type PrismaClientOptions,
} from '../../src/shared/infrastructure/database/prisma-client';
import { apiDatabaseUrl, testDatabaseUrl } from './test-database-url';

// Arrange and assert run as the user of TEST_DATABASE_URL, a superuser that bypasses
// RLS and reads every column. The client is built as the API builds its own, so the
// instants the tests write and read are as right as the ones under test.
export function connect(options: PrismaClientOptions = {}): PrismaClient {
  return createPrismaClient(testDatabaseUrl(), options);
}

// The code under test connects as the API does: as app_api, through the same client
// the API builds. A privilege the API lacks fails the test, as it would fail a request.
export function connectAsApi(options: PrismaClientOptions = {}): PrismaClient {
  return createPrismaClient(apiDatabaseUrl(), options);
}

export async function clearDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`TRUNCATE booking_guests, bookings, idempotency_keys, refresh_tokens, login_attempts, users, rooms, companies`;
}
