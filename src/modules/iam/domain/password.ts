import { InvalidPasswordError } from './errors/invalid-password.error';

const MIN_LENGTH = 12;
const MAX_LENGTH = 128;

// A password as its user typed it, before the hash: never trimmed, since spaces are
// part of it. The ceiling keeps anyone from making the server hash a huge text.
export class Password {
  private constructor(readonly value: string) {}

  static create(raw: string): Password {
    const length = Array.from(raw).length;

    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      throw new InvalidPasswordError();
    }

    return new Password(raw);
  }
}
