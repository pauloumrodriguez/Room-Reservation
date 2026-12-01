import { RandomRefreshTokenGenerator } from './random-refresh-token-generator';

describe('RandomRefreshTokenGenerator', () => {
  const generator = new RandomRefreshTokenGenerator();

  it('makes a token with the rt_ prefix and 32 random bytes in base64url', () => {
    expect(generator.generate()).toMatch(/^rt_[A-Za-z0-9_-]{43}$/);
  });

  it('never repeats a token', () => {
    const tokens = new Set(Array.from({ length: 100 }, () => generator.generate()));

    expect(tokens.size).toBe(100);
  });
});
