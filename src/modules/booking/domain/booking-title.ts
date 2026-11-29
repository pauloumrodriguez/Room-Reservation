import { InvalidBookingTitleError } from './errors/invalid-booking-title.error';

const MIN_LENGTH = 3;
const MAX_LENGTH = 100;

export class BookingTitle {
  private constructor(readonly value: string) {}

  static create(raw: string): BookingTitle {
    const value = raw.trim();

    if (value.length < MIN_LENGTH || value.length > MAX_LENGTH) {
      throw new InvalidBookingTitleError();
    }

    return new BookingTitle(value);
  }
}
