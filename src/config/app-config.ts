const DEFAULT_PORT = 3000;
const MIN_JWT_SECRET_LENGTH = 32;

export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
}

// Reads and checks the environment once, at startup: a missing or weak value stops
// the API before it serves anything, instead of failing on the first request.
export function loadAppConfig(env: NodeJS.ProcessEnv): AppConfig {
  const missing = ['DATABASE_URL', 'JWT_SECRET'].filter((name) => !env[name]);

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}.`);
  }

  const databaseUrl = env.DATABASE_URL ?? '';
  const jwtSecret = env.JWT_SECRET ?? '';
  const port = env.PORT === undefined ? DEFAULT_PORT : Number(env.PORT);

  if (jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must have at least ${String(MIN_JWT_SECRET_LENGTH)} characters.`);
  }

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be a number between 1 and 65535.');
  }

  return { port, databaseUrl, jwtSecret };
}
