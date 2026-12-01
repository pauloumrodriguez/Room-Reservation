import { existsSync } from 'node:fs';

import { PrismaPg } from '@prisma/adapter-pg';

import { loadSeedConfig } from './config/seed-config';
import { PrismaClient } from './generated/prisma/client';
import { Argon2PasswordHasher } from './modules/iam/infrastructure/argon2-password-hasher';
import { seedBuildingAdmin } from './modules/iam/infrastructure/seed-building-admin';
import { TenantContext } from './shared/infrastructure/database/tenant-context';
import { TenantDatabase } from './shared/infrastructure/database/tenant-database';
import { UuidV7Generator } from './shared/infrastructure/uuid-v7-generator';

// npm run db:seed. Compiled with the API, so it also runs where only dist/ exists.
async function seed(): Promise<void> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  const { databaseUrl, admin } = loadSeedConfig(process.env);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const context = new TenantContext();

  try {
    const result = await seedBuildingAdmin(admin, {
      database: new TenantDatabase(prisma, context),
      context,
      passwords: new Argon2PasswordHasher(),
      ids: new UuidV7Generator(),
    });

    console.log(
      result === 'created'
        ? `Created the BUILDING_ADMIN ${admin.email}.`
        : `A user with the email ${admin.email} already exists. Nothing changed.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
