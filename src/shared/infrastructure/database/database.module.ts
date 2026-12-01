import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';

import type { AppConfig } from '../../../config/app-config';
import { APP_CONFIG } from '../../../config/app-config.module';
import { PrismaClient } from '../../../generated/prisma/client';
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
      useFactory: (config: AppConfig) =>
        new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) }),
      inject: [APP_CONFIG],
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
  exports: [TenantContext, TenantDatabase],
})
export class DatabaseModule {}
