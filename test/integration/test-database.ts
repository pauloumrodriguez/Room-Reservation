import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../src/generated/prisma/client';
import { testDatabaseUrl } from './test-database-url';

export function connect(options: { maxConnections?: number } = {}): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: testDatabaseUrl(),
    max: options.maxConnections ?? 10,
  });

  return new PrismaClient({ adapter });
}

// Arrange and assert run as the connection user, a superuser that bypasses RLS.
// The code under test always goes through TenantDatabase, which switches to app_user.
export async function clearDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`TRUNCATE booking_guests, bookings, idempotency_keys, refresh_tokens, users, rooms, companies`;
}
