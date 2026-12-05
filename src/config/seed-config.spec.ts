import { loadSeedConfig } from './seed-config';

const ENV = {
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/room_reservation',
  SEED_ADMIN_NAME: 'Building Admin',
  SEED_ADMIN_EMAIL: ' Admin@Building.com ',
  SEED_ADMIN_PASSWORD: 'a long enough password',
};

describe('loadSeedConfig', () => {
  it('reads the database and the first BUILDING_ADMIN, with the email in lower case', () => {
    expect(loadSeedConfig(ENV)).toEqual({
      databaseUrl: ENV.DATABASE_URL,
      admin: {
        name: 'Building Admin',
        email: 'admin@building.com',
        password: 'a long enough password',
      },
    });
  });

  it('names every missing variable at once', () => {
    expect(() => loadSeedConfig({ DATABASE_URL: ENV.DATABASE_URL })).toThrow(
      'Missing environment variables: SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD.',
    );
  });

  it('refuses an email without an @', () => {
    expect(() => loadSeedConfig({ ...ENV, SEED_ADMIN_EMAIL: 'admin' })).toThrow(
      'SEED_ADMIN_EMAIL is not a valid email.',
    );
  });

  // The same rule as a password created through the API, counted the same way.
  it.each([
    ['shorter than 12 characters', 'x'.repeat(11)],
    ['longer than 128 characters', 'x'.repeat(129)],
    ['of 11 characters that take 22 UTF-16 units', '🔑'.repeat(11)],
  ])('refuses a password %s', (_case, password) => {
    expect(() => loadSeedConfig({ ...ENV, SEED_ADMIN_PASSWORD: password })).toThrow(
      'SEED_ADMIN_PASSWORD must have 12 to 128 characters.',
    );
  });

  it.each([
    ['of 12 characters', 'x'.repeat(12)],
    ['of 128 characters', 'x'.repeat(128)],
  ])('accepts a password %s', (_case, password) => {
    expect(loadSeedConfig({ ...ENV, SEED_ADMIN_PASSWORD: password }).admin.password).toBe(password);
  });
});
