import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { testDatabaseUrl } from './test-database-url';

// Runs once, before the integration tests, outside Jest's module system: it must not
// import the Prisma Client. It brings the test database up to the latest migration,
// gives app_api, the role the code under test signs in with, its local password, and
// moves the database to a time zone other than UTC.
// prisma migrate deploy also creates the database when it does not exist yet.
export default function globalSetup(): void {
  const prismaCli = join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
  const run = (...args: string[]): void => {
    execFileSync(process.execPath, [prismaCli, ...args], {
      env: { ...process.env, MIGRATION_DATABASE_URL: testDatabaseUrl() },
      stdio: 'inherit',
    });
  };

  run('migrate', 'deploy');
  run('db', 'execute', '--file', join('prisma', 'dev-roles.sql'));
  run('db', 'execute', '--file', join('test', 'integration', 'time-zone.sql'));
}
