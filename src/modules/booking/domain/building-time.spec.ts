import { formatLocalDate, localDayBounds, parseLocalDate, toLocalParts } from './building-time';

describe('toLocalParts', () => {
  it('converts a UTC instant to the building local time', () => {
    const instant = new Date('2026-12-01T14:00:00Z');
    const result = toLocalParts(instant);

    expect(result).toEqual({ year: 2026, month: 12, day: 1, hour: 11, minute: 0 });
  });

  it('keeps the previous local day when the UTC date is already the next day', () => {
    const instant = new Date('2026-12-02T02:00:00Z');
    const result = toLocalParts(instant);

    expect(result).toEqual({ year: 2026, month: 12, day: 1, hour: 23, minute: 0 });
  });

  it('keeps the minutes', () => {
    const instant = new Date('2026-12-01T14:45:00Z');
    const result = toLocalParts(instant);

    expect(result).toEqual({ year: 2026, month: 12, day: 1, hour: 11, minute: 45 });
  });

  it('returns hour 0 at local midnight', () => {
    const instant = new Date('2026-12-01T03:00:00Z');
    const result = toLocalParts(instant);

    expect(result).toEqual({ year: 2026, month: 12, day: 1, hour: 0, minute: 0 });
  });
});

describe('parseLocalDate', () => {
  it('reads a YYYY-MM-DD date', () => {
    expect(parseLocalDate('2026-12-01')).toEqual({ year: 2026, month: 12, day: 1 });
  });

  it('accepts the 29th of February in a leap year', () => {
    expect(parseLocalDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it.each([
    ['a day the month does not have', '2026-02-30'],
    ['the 29th of February outside a leap year', '2026-02-29'],
    ['the 29th of February of a century that is not a leap year', '2100-02-29'],
    ['month 13', '2026-13-01'],
    ['month 0', '2026-00-10'],
    ['day 0', '2026-12-00'],
    ['a month without the leading zero', '2026-1-05'],
    ['a date with a time', '2026-12-01T00:00'],
    ['another separator', '2026/12/01'],
    ['an empty text', ''],
  ])('rejects %s', (_case, text) => {
    expect(parseLocalDate(text)).toBeUndefined();
  });
});

describe('formatLocalDate', () => {
  it('writes the date as YYYY-MM-DD, with leading zeros', () => {
    expect(formatLocalDate({ year: 2026, month: 3, day: 5 })).toBe('2026-03-05');
  });
});

describe('localDayBounds', () => {
  it('starts and ends the day at local midnight', () => {
    expect(localDayBounds({ year: 2026, month: 12, day: 1 })).toEqual({
      start: new Date('2026-12-01T03:00:00Z'),
      end: new Date('2026-12-02T03:00:00Z'),
    });
  });

  it('ends the last day of the year in the next year', () => {
    expect(localDayBounds({ year: 2026, month: 12, day: 31 })).toEqual({
      start: new Date('2026-12-31T03:00:00Z'),
      end: new Date('2027-01-01T03:00:00Z'),
    });
  });

  // Sao Paulo had daylight saving time until 2019. The rule does not assume it is gone.
  it('starts the day at 01:00 when the clocks skipped midnight', () => {
    // On 2018-11-04 the clocks jumped from 00:00 to 01:00: the day had 23 hours.
    expect(localDayBounds({ year: 2018, month: 11, day: 4 })).toEqual({
      start: new Date('2018-11-04T03:00:00Z'),
      end: new Date('2018-11-05T02:00:00Z'),
    });
  });

  it('keeps the repeated hour inside the day when the clocks went back', () => {
    // On 2019-02-16 the clocks went back from 24:00 to 23:00: the day had 25 hours.
    expect(localDayBounds({ year: 2019, month: 2, day: 16 })).toEqual({
      start: new Date('2019-02-16T02:00:00Z'),
      end: new Date('2019-02-17T03:00:00Z'),
    });
  });
});
