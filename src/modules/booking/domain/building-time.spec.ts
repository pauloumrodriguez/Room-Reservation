import { toLocalParts } from './building-time';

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
