import { UuidV7Generator } from './uuid-v7-generator';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('UuidV7Generator', () => {
  it('creates version 7 UUIDs', () => {
    expect(new UuidV7Generator().generate()).toMatch(UUID_V7);
  });

  it('starts each id with the current time in milliseconds', () => {
    const millis = Date.parse('2026-12-01T14:00:00.123Z');
    const id = new UuidV7Generator(() => millis).generate();

    const timestamp = Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);

    expect(timestamp).toBe(millis);
  });

  it('sorts ids in the order they were created', () => {
    let millis = Date.parse('2026-12-01T14:00:00Z');
    const generator = new UuidV7Generator(() => millis);

    const ids = Array.from({ length: 5 }, () => {
      millis += 1;
      return generator.generate();
    });

    expect([...ids].sort()).toEqual(ids);
  });

  it('creates different ids within the same millisecond', () => {
    const generator = new UuidV7Generator(() => Date.parse('2026-12-01T14:00:00Z'));

    const ids = new Set(Array.from({ length: 1000 }, () => generator.generate()));

    expect(ids.size).toBe(1000);
  });
});
