import { plainToInstance } from 'class-transformer';

import { ToBoolean, ToInteger, Trim } from './transforms';

class Params {
  @Trim()
  name?: unknown;

  @ToBoolean()
  isActive?: unknown;

  @ToInteger()
  limit?: unknown;
}

const parse = (plain: Record<string, unknown>): Params => plainToInstance(Params, plain);

describe('Trim', () => {
  it('trims a text', () => {
    expect(parse({ name: '  Acme Inc  ' }).name).toBe('Acme Inc');
  });

  it('leaves anything else for the validators to refuse', () => {
    expect(parse({ name: 42 }).name).toBe(42);
  });
});

describe('ToBoolean', () => {
  it('reads true and false from the query string', () => {
    expect(parse({ isActive: 'true' }).isActive).toBe(true);
    expect(parse({ isActive: 'false' }).isActive).toBe(false);
  });

  // Boolean('false') is true, which is why the conversion cannot be implicit.
  it('leaves any other text for the validators to refuse', () => {
    expect(parse({ isActive: 'yes' }).isActive).toBe('yes');
    expect(parse({ isActive: ['true', 'false'] }).isActive).toEqual(['true', 'false']);
  });
});

describe('ToInteger', () => {
  it('reads a whole number from the query string', () => {
    expect(parse({ limit: '25' }).limit).toBe(25);
  });

  // Number() would turn '' into 0, '0x10' into 16 and '1e2' into 100.
  it('leaves anything that is not made of digits for the validators to refuse', () => {
    expect(parse({ limit: '' }).limit).toBe('');
    expect(parse({ limit: '0x10' }).limit).toBe('0x10');
    expect(parse({ limit: '1e2' }).limit).toBe('1e2');
    expect(parse({ limit: '1.5' }).limit).toBe('1.5');
  });
});
