import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../src/generated/prisma/client';
import { createPrismaClient } from '../../src/shared/infrastructure/database/prisma-client';
import { apiDatabaseUrl, testDatabaseUrl } from './test-database-url';

interface ConnectionOptions {
  maxConnections?: number;
}

// Arrange and assert run as the user of TEST_DATABASE_URL, a superuser that bypasses
// RLS and reads every column.
export function connect(options: ConnectionOptions = {}): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: testDatabaseUrl(),
    max: options.maxConnections ?? 10,
  });

  return new PrismaClient({ adapter });
}

// The code under test connects as the API does: as app_api, through the same client
// the API builds. A privilege the API lacks fails the test, as it would fail a request.
export function connectAsApi(options: ConnectionOptions = {}): PrismaClient {
  return createPrismaClient(apiDatabaseUrl(), options);
}

export async function clearDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`TRUNCATE booking_guests, bookings, idempotency_keys, refresh_tokens, users, rooms, companies`;
}
