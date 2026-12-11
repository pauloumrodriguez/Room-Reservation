import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../../generated/prisma/client';

const DEFAULT_MAX_CONNECTIONS = 10;

export interface PrismaClientOptions {
  maxConnections?: number;
}

// The one place that opens the connection pool of the API. The API, the seed script
// and the integration tests all build their client here, so the three of them reach
// the database in the same way.
export function createPrismaClient(
  databaseUrl: string,
  options: PrismaClientOptions = {},
): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    max: options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
  });

  return new PrismaClient({ adapter });
}
