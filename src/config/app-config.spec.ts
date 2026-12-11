import { loadAppConfig } from './app-config';

const SECRET = 'a'.repeat(32);
const DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/room_reservation';

describe('loadAppConfig', () => {
  it('reads the port, the database, the JWT secret and the proxies to trust', () => {
    expect(
      loadAppConfig({ PORT: '8080', DATABASE_URL, JWT_SECRET: SECRET, TRUST_PROXY_HOPS: '1' }),
    ).toEqual({
      port: 8080,
      databaseUrl: DATABASE_URL,
      jwtSecret: SECRET,
      trustProxyHops: 1,
    });
  });

  it('listens on port 3000 when PORT is not set', () => {
    expect(loadAppConfig({ DATABASE_URL, JWT_SECRET: SECRET }).port).toBe(3000);
  });

  it('names every missing variable at once', () => {
    expect(() => loadAppConfig({})).toThrow(
      'Missing environment variables: DATABASE_URL, JWT_SECRET.',
    );
  });

  it('refuses a JWT secret shorter than 32 characters, which could be guessed', () => {
    expect(() => loadAppConfig({ DATABASE_URL, JWT_SECRET: 'short' })).toThrow(
      'JWT_SECRET must have at least 32 characters.',
    );
  });

  it('refuses a port that is not a number', () => {
    expect(() => loadAppConfig({ PORT: 'http', DATABASE_URL, JWT_SECRET: SECRET })).toThrow(
      'PORT must be a number between 1 and 65535.',
    );
  });

  it('trusts no proxy when TRUST_PROXY_HOPS is not set', () => {
    expect(loadAppConfig({ DATABASE_URL, JWT_SECRET: SECRET }).trustProxyHops).toBe(0);
  });

  it.each(['-1', '1.5', 'one', 'true', '', ' 1'])(
    'refuses %p as the number of proxies to trust',
    (hops) => {
      expect(() =>
        loadAppConfig({ DATABASE_URL, JWT_SECRET: SECRET, TRUST_PROXY_HOPS: hops }),
      ).toThrow('TRUST_PROXY_HOPS must be a whole number, zero or more.');
    },
  );
});
