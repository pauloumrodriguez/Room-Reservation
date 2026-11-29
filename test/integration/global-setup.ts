import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { testDatabaseUrl } from './test-database-url';

// Runs once, before the integration tests, outside Jest's module system: it must not
// import the Prisma Client. It brings the test database up to the latest migration.
// prisma migrate deploy also creates the database when it does not exist yet.
export default function globalSetup(): void {
  const prismaCli = join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');

  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: testDatabaseUrl() },
    stdio: 'inherit',
  });
}
