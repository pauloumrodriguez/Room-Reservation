import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

import type { PasswordHasher } from '../application/ports/password-hasher';

export interface Argon2Cost {
  memory: number;
  passes: number;
  parallelism: number;
}

// The OWASP minimum for Argon2id: 19 MiB of memory, 2 passes and 1 lane.
const RECOMMENDED_COST: Argon2Cost = { memory: 19456, passes: 2, parallelism: 1 };
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const PHC_STRING =
  /^\$argon2id\$v=19\$m=(?<memory>\d+),t=(?<passes>\d+),p=(?<parallelism>\d+)\$(?<salt>[A-Za-z0-9+/]+)\$(?<hash>[A-Za-z0-9+/]+)$/;

interface StoredHash {
  cost: Argon2Cost;
  salt: Buffer;
  hash: Buffer;
}

// Uses the Argon2id built into Node 24, with no native library to install. The
// result is a PHC string ($argon2id$v=19$m=...,t=...,p=...$salt$hash), the same
// format other Argon2 libraries write, with the cost inside it: verify() reads the
// cost from the stored hash, so it can be raised later without breaking old passwords.
export class Argon2PasswordHasher implements PasswordHasher {
  constructor(private readonly cost: Argon2Cost = RECOMMENDED_COST) {}

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const hash = await derive(password, salt, this.cost, HASH_BYTES);
    const { memory, passes, parallelism } = this.cost;
    const parameters = `m=${String(memory)},t=${String(passes)},p=${String(parallelism)}`;

    return `$argon2id$v=19$${parameters}$${encode(salt)}$${encode(hash)}`;
  }

  async verify(password: string, storedHash: string): Promise<boolean> {
    const stored = parse(storedHash);

    if (stored === undefined) {
      return false;
    }

    const hash = await derive(password, stored.salt, stored.cost, stored.hash.length);

    return timingSafeEqual(hash, stored.hash);
  }
}

function parse(phcString: string): StoredHash | undefined {
  const groups = PHC_STRING.exec(phcString)?.groups;

  if (
    groups?.memory === undefined ||
    groups.passes === undefined ||
    groups.parallelism === undefined ||
    groups.salt === undefined ||
    groups.hash === undefined
  ) {
    return undefined;
  }

  return {
    cost: {
      memory: Number(groups.memory),
      passes: Number(groups.passes),
      parallelism: Number(groups.parallelism),
    },
    salt: Buffer.from(groups.salt, 'base64'),
    hash: Buffer.from(groups.hash, 'base64'),
  };
}

function derive(password: string, salt: Buffer, cost: Argon2Cost, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        memory: cost.memory,
        passes: cost.passes,
        parallelism: cost.parallelism,
        tagLength: length,
      },
      (error, hash) => {
        if (error === null) {
          resolve(hash);
        } else {
          reject(error);
        }
      },
    );
  });
}

// PHC strings use standard base64 without the = padding.
function encode(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}
