import { CLOSING_MINUTE, formatMinuteOfDay, OPENING_MINUTE } from './business-hours';

describe('formatMinuteOfDay', () => {
  it('shows the opening and closing minutes as clock times', () => {
    expect(formatMinuteOfDay(OPENING_MINUTE)).toBe('08:00');
    expect(formatMinuteOfDay(CLOSING_MINUTE)).toBe('23:00');
  });

  it('pads the hour and the minutes with zeros', () => {
    expect(formatMinuteOfDay(75)).toBe('01:15');
  });

  it('shows midnight as 00:00', () => {
    expect(formatMinuteOfDay(0)).toBe('00:00');
  });
});
