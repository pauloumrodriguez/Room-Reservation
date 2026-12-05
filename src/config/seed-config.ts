import { Password } from '../modules/iam/domain/password';

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;
const REQUIRED = ['DATABASE_URL', 'SEED_ADMIN_NAME', 'SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD'];

export interface SeedConfig {
  databaseUrl: string;
  admin: {
    name: string;
    email: string;
    password: string;
  };
}

// The values of npm run db:seed. They live in .env, never in the code or in Git.
export function loadSeedConfig(env: NodeJS.ProcessEnv): SeedConfig {
  const missing = REQUIRED.filter((name) => !env[name]?.trim());

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}.`);
  }

  const email = (env.SEED_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = env.SEED_ADMIN_PASSWORD ?? '';

  if (!EMAIL_SHAPE.test(email)) {
    throw new Error('SEED_ADMIN_EMAIL is not a valid email.');
  }

  // The first BUILDING_ADMIN follows the password rule of every other user.
  try {
    Password.create(password);
  } catch {
    throw new Error('SEED_ADMIN_PASSWORD must have 12 to 128 characters.');
  }

  return {
    databaseUrl: env.DATABASE_URL ?? '',
    admin: { name: (env.SEED_ADMIN_NAME ?? '').trim(), email, password },
  };
}
