import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';

import type { AppConfig } from '../../../config/app-config';
import { APP_CONFIG } from '../../../config/app-config.module';
import { PrismaClient } from '../../../generated/prisma/client';
import { DatabaseRoleCheck } from './database-role-check';
import { DatabaseSessionCheck } from './database-session-check';
import { createPrismaClient } from './prisma-client';
import { TenantContext } from './tenant-context';
import { TenantDatabase } from './tenant-database';

@Injectable()
class PrismaShutdown implements OnApplicationShutdown {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
  }
}

// One connection pool for the whole API. Modules get TenantDatabase, never the
// PrismaClient itself, so every query runs inside a tenant transaction.
@Global()
@Module({
  providers: [
    {
      provide: PrismaClient,
      useFactory: (config: AppConfig) => createPrismaClient(config.databaseUrl),
      inject: [APP_CONFIG],
    },
    {
      provide: DatabaseRoleCheck,
      useFactory: (prisma: PrismaClient) => new DatabaseRoleCheck(prisma),
      inject: [PrismaClient],
    },
    {
      provide: DatabaseSessionCheck,
      useFactory: (prisma: PrismaClient) => new DatabaseSessionCheck(prisma),
      inject: [PrismaClient],
    },
    { provide: TenantContext, useFactory: () => new TenantContext() },
    {
      provide: TenantDatabase,
      useFactory: (prisma: PrismaClient, context: TenantContext) =>
        new TenantDatabase(prisma, context),
      inject: [PrismaClient, TenantContext],
    },
    PrismaShutdown,
  ],
  exports: [TenantContext, TenantDatabase, DatabaseRoleCheck, DatabaseSessionCheck],
})
export class DatabaseModule {}
