import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { IsLocalDate, ToLocalDate } from './local-date-query';

class Params {
  @IsLocalDate()
  @ToLocalDate()
  date?: unknown;
}

function parse(plain: Record<string, unknown>): { date: unknown; failed: string[] } {
  const params = plainToInstance(Params, plain);
  const failed = validateSync(params).flatMap((error) =>
    Object.entries(error.constraints ?? {}).map(
      ([constraint, message]) => `${constraint}: ${message}`,
    ),
  );

  return { date: params.date, failed };
}

describe('ToLocalDate and IsLocalDate', () => {
  it('read a day of the calendar from the query string', () => {
    expect(parse({ date: '2026-12-01' })).toEqual({
      date: { year: 2026, month: 12, day: 1 },
      failed: [],
    });
  });

  it('accept the 29th of February of a leap year', () => {
    expect(parse({ date: '2028-02-29' }).failed).toEqual([]);
  });

  it.each([
    ['a missing date', {}],
    ['an empty text', { date: '' }],
    ['a day the calendar does not have', { date: '2026-02-30' }],
    ['a month that does not exist', { date: '2026-13-01' }],
    ['a date without the zeros', { date: '2026-12-1' }],
    ['a date and a time', { date: '2026-12-01T09:00:00-03:00' }],
    ['a date in another order', { date: '01/12/2026' }],
    ['the date twice', { date: ['2026-12-01', '2026-12-02'] }],
    ['an object made of texts', { date: { year: '2026', month: '12', day: '1' } }],
  ])('refuse %s', (_case, plain) => {
    expect(parse(plain).failed).toEqual([
      'isLocalDate: date must be a real date in the YYYY-MM-DD format',
    ]);
  });
});
