import type { AppConfig } from '../src/config/app-config';

export const TEST_JWT_SECRET = 'a-secret-for-the-tests-only-of-32-chars+';

// What AppModule asks for, in a test. The database of this address does not exist: a
// test that reaches one passes its own databaseUrl.
export function testAppConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    databaseUrl: 'postgresql://unused:unused@localhost:1/unused',
    jwtSecret: TEST_JWT_SECRET,
    trustProxyHops: 0,
    corsAllowedOrigins: [],
    ...overrides,
  };
}
