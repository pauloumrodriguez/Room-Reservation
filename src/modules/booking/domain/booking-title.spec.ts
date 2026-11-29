import { BookingTitle } from './booking-title';
import { InvalidBookingTitleError } from './errors/invalid-booking-title.error';

describe('BookingTitle', () => {
  it('keeps a valid title', () => {
    const title = BookingTitle.create('Sprint planning');

    expect(title.value).toBe('Sprint planning');
  });

  it('removes spaces around the title', () => {
    const title = BookingTitle.create('  Sprint planning  ');

    expect(title.value).toBe('Sprint planning');
  });

  it('accepts the shortest and the longest valid titles', () => {
    const shortest = BookingTitle.create('abc');
    const longest = BookingTitle.create('a'.repeat(100));

    expect(shortest.value).toBe('abc');
    expect(longest.value).toHaveLength(100);
  });

  it('rejects a title shorter than 3 characters', () => {
    expect(() => BookingTitle.create('ab')).toThrow(InvalidBookingTitleError);
  });

  it('counts the characters after trimming', () => {
    expect(() => BookingTitle.create('  ab  ')).toThrow(InvalidBookingTitleError);
  });

  it('rejects an empty title', () => {
    expect(() => BookingTitle.create('')).toThrow(InvalidBookingTitleError);
    expect(() => BookingTitle.create('     ')).toThrow(InvalidBookingTitleError);
  });

  it('rejects a title longer than 100 characters', () => {
    expect(() => BookingTitle.create('a'.repeat(101))).toThrow(InvalidBookingTitleError);
  });
});
