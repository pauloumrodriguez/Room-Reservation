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

  it('refuses a password shorter than 12 characters, the minimum of the API', () => {
    expect(() => loadSeedConfig({ ...ENV, SEED_ADMIN_PASSWORD: 'short' })).toThrow(
      'SEED_ADMIN_PASSWORD must have at least 12 characters.',
    );
  });
});
