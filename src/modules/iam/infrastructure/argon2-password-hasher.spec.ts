import { Argon2PasswordHasher } from './argon2-password-hasher';

const PASSWORD = 'correct horse battery staple';

// Made by argon2-cffi, which wraps the reference C implementation of Argon2.
const REFERENCE_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$ZDYIXBtMI1c7v8vKJYTH4Q$q9yDSGH5Nhq2i/9rbyvMvC6VWtXCDA2TptWhl+Sjkfo';

describe('Argon2PasswordHasher', () => {
  const hasher = new Argon2PasswordHasher();

  it('stores the password as an Argon2id hash with the recommended cost', async () => {
    const hash = await hasher.hash(PASSWORD);

    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(hash).not.toContain(PASSWORD);
  });

  it('accepts the password that made the hash', async () => {
    const hash = await hasher.hash(PASSWORD);

    await expect(hasher.verify(PASSWORD, hash)).resolves.toBe(true);
  });

  it('refuses any other password', async () => {
    const hash = await hasher.hash(PASSWORD);

    await expect(hasher.verify('correct horse battery stapler', hash)).resolves.toBe(false);
  });

  it('uses a new salt every time', async () => {
    const [first, second] = await Promise.all([hasher.hash(PASSWORD), hasher.hash(PASSWORD)]);

    expect(first).not.toBe(second);
  });

  it('reads a hash made by the reference implementation', async () => {
    await expect(hasher.verify(PASSWORD, REFERENCE_HASH)).resolves.toBe(true);
  });

  it('checks a hash with the cost written in it, so the cost can change later', async () => {
    const cheaper = new Argon2PasswordHasher({ memory: 8192, passes: 3, parallelism: 1 });
    const oldHash = await cheaper.hash(PASSWORD);

    await expect(hasher.verify(PASSWORD, oldHash)).resolves.toBe(true);
  });

  it.each([
    ['empty', ''],
    ['bcrypt', '$2b$12$abcdefghijklmnopqrstuuvwxyz0123456789ABCDEFGHIJKLMNOPQ'],
    ['argon2i', REFERENCE_HASH.replace('argon2id', 'argon2i')],
    ['broken parameters', REFERENCE_HASH.replace('m=19456', 'm=abc')],
  ])('refuses a hash in another format (%s)', async (_name, hash) => {
    await expect(hasher.verify(PASSWORD, hash)).resolves.toBe(false);
  });
});
