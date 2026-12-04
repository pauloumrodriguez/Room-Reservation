import { parseInstant } from './instant';

describe('parseInstant', () => {
  it.each([
    ['2026-12-01T12:00:00Z', '2026-12-01T12:00:00.000Z'],
    ['2026-12-01T09:00:00-03:00', '2026-12-01T12:00:00.000Z'],
    ['2026-12-01T13:30:00+01:30', '2026-12-01T12:00:00.000Z'],
    ['2026-12-01T12:00Z', '2026-12-01T12:00:00.000Z'],
    ['2026-12-01T12:00:00.250Z', '2026-12-01T12:00:00.250Z'],
    ['2028-02-29T12:00:00Z', '2028-02-29T12:00:00.000Z'],
  ])('reads %s as the instant %s', (text, instant) => {
    expect(parseInstant(text)?.toISOString()).toBe(instant);
  });

  it.each([
    ['without an offset', '2026-12-01T12:00:00'],
    ['a plain date', '2026-12-01'],
    ['a day the calendar does not have', '2026-02-30T12:00:00Z'],
    ['hour 24', '2026-12-01T24:00:00Z'],
    ['minute 60', '2026-12-01T12:60:00Z'],
    ['second 60', '2026-12-01T12:00:60Z'],
    ['an offset of more than 23 hours', '2026-12-01T12:00:00+24:00'],
    ['an offset without the colon', '2026-12-01T12:00:00-0300'],
    ['words', 'tomorrow'],
  ])('refuses %s', (_case, text) => {
    expect(parseInstant(text)).toBeUndefined();
  });
});
