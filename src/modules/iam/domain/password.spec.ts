import { InvalidPasswordError } from './errors/invalid-password.error';
import { Password } from './password';

// docs/01: the first password has at least 12 characters. The ceiling of 128 keeps
// anyone from making the server hash a huge text on purpose.
describe('Password', () => {
  it('accepts 12 and 128 characters, kept as typed', () => {
    expect(Password.create(' x'.repeat(6)).value).toBe(' x'.repeat(6));
    expect(Password.create('x'.repeat(128)).value).toHaveLength(128);
  });

  it('refuses 11 and 129 characters', () => {
    expect(() => Password.create('x'.repeat(11))).toThrow(InvalidPasswordError);
    expect(() => Password.create('x'.repeat(129))).toThrow(InvalidPasswordError);
  });

  it('counts an emoji as one character', () => {
    expect(() => Password.create('\u{1F511}'.repeat(11))).toThrow(InvalidPasswordError);
    expect(Password.create('\u{1F511}'.repeat(12)).value).toBe('\u{1F511}'.repeat(12));
  });
});
