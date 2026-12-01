import { randomBytes } from 'node:crypto';

import type { IdGenerator } from '../application/id-generator';

// UUID v7 (RFC 9562): 48 bits of Unix time in milliseconds, then random bits.
// Ids created later sort later, so new rows land at the end of the primary key
// index instead of in random pages, as UUID v4 would.
export class UuidV7Generator implements IdGenerator {
  constructor(private readonly nowInMillis: () => number = Date.now) {}

  generate(): string {
    const bytes = randomBytes(16);

    bytes.writeUIntBE(this.nowInMillis(), 0, 6);
    bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x70, 6);
    bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);

    const hex = bytes.toString('hex');

    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
  }
}
