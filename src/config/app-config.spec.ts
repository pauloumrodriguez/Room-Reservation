import { loadAppConfig } from './app-config';

const SECRET = 'a'.repeat(32);
const DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/room_reservation';

describe('loadAppConfig', () => {
  it('reads the port, the database, the JWT secret, the proxies to trust and the origins', () => {
    expect(
      loadAppConfig({
        PORT: '8080',
        DATABASE_URL,
        JWT_SECRET: SECRET,
        TRUST_PROXY_HOPS: '1',
        CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      }),
    ).toEqual({
      port: 8080,
      databaseUrl: DATABASE_URL,
      jwtSecret: SECRET,
      trustProxyHops: 1,
      corsAllowedOrigins: ['https://app.example.com'],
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

  it.each([undefined, '', '   '])(
    'allows no other origin when CORS_ALLOWED_ORIGINS is %p',
    (origins) => {
      expect(
        loadAppConfig({ DATABASE_URL, JWT_SECRET: SECRET, CORS_ALLOWED_ORIGINS: origins })
          .corsAllowedOrigins,
      ).toEqual([]);
    },
  );

  it.each([
    'http://localhost:5173',
    'https://app.example.com:8443',
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
  ])('takes %s as an origin', (origin) => {
    expect(
      loadAppConfig({ DATABASE_URL, JWT_SECRET: SECRET, CORS_ALLOWED_ORIGINS: origin })
        .corsAllowedOrigins,
    ).toEqual([origin]);
  });

  it('reads several origins, separated by commas', () => {
    expect(
      loadAppConfig({
        DATABASE_URL,
        JWT_SECRET: SECRET,
        CORS_ALLOWED_ORIGINS:
          'https://app.example.com, http://localhost:5173 ,https://app.example.com',
      }).corsAllowedOrigins,
    ).toEqual(['https://app.example.com', 'http://localhost:5173']);
  });

  it.each([
    ['every origin', '*'],
    ['a pattern', 'https://*.example.com'],
    ['an origin with a path', 'https://app.example.com/app'],
    ['an origin with a slash at the end', 'https://app.example.com/'],
    ['a host without a scheme', 'app.example.com'],
    ['a scheme that is not HTTP', 'ftp://app.example.com'],
    ['an origin with a user', 'https://ana@app.example.com'],
    ['an origin in capital letters', 'HTTPS://APP.EXAMPLE.COM'],
    ['the origin null', 'null'],
    ['an origin with the port its scheme already implies', 'https://app.example.com:443'],
    ['an empty entry', 'https://app.example.com,'],
    ['two origins without a comma', 'https://app.example.com https://other.example.com'],
  ])('refuses %s among the origins', (_case, origins) => {
    expect(() =>
      loadAppConfig({ DATABASE_URL, JWT_SECRET: SECRET, CORS_ALLOWED_ORIGINS: origins }),
    ).toThrow(
      'CORS_ALLOWED_ORIGINS must be a list of origins such as https://app.example.com, separated by commas.',
    );
  });
});
