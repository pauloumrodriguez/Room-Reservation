import { InvalidBookingTitleError } from './errors/invalid-booking-title.error';

const MIN_LENGTH = 3;
const MAX_LENGTH = 100;

export class BookingTitle {
  private constructor(readonly value: string) {}

  // Counted in Unicode code points, as char_length() counts it in the CHECK of the
  // database: an emoji is one character, not the two UTF-16 units of string.length.
  static create(raw: string): BookingTitle {
    const value = raw.trim();
    const length = Array.from(value).length;

    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      throw new InvalidBookingTitleError();
    }

    return new BookingTitle(value);
  }
}
