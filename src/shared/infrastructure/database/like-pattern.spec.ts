import { escapeLike } from './like-pattern';

describe('escapeLike', () => {
  it('makes the wildcards of LIKE match only themselves', () => {
    expect(escapeLike('50%_off')).toBe('50\\%\\_off');
  });

  it('escapes the escape character too', () => {
    expect(escapeLike('a\\b')).toBe('a\\\\b');
  });

  it('leaves ordinary text alone', () => {
    expect(escapeLike('ana.souza@acme.com')).toBe('ana.souza@acme.com');
  });
});
