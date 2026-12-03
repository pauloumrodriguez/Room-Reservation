export const BUILDING_TIME_ZONE = 'America/Sao_Paulo';

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: BUILDING_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

export function toLocalParts(instant: Date): LocalParts {
  const parts = formatter.formatToParts(instant);

  function read(type: Intl.DateTimeFormatPartTypes): number {
    const part = parts.find((item) => item.type === type);
    if (part === undefined) {
      throw new Error(`Missing date part: ${type}`);
    }
    return Number(part.value);
  }

  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}

export interface LocalDate {
  year: number;
  month: number;
  day: number;
}

// The instants where a local day starts (included) and the next one starts (excluded).
export interface LocalDayBounds {
  start: Date;
  end: Date;
}

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HALF_DAY_MS = 12 * 60 * 60 * 1000;

// Reads "2026-12-01". Anything else, including a day the calendar does not have
// (2026-02-30), gives undefined.
export function parseLocalDate(text: string): LocalDate | undefined {
  const match = LOCAL_DATE_PATTERN.exec(text);

  if (match === null) {
    return undefined;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const isRealDay = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);

  return isRealDay ? { year, month, day } : undefined;
}

export function formatLocalDate(date: LocalDate): string {
  const year = String(date.year).padStart(4, '0');
  const month = String(date.month).padStart(2, '0');
  const day = String(date.day).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function localDayBounds(date: LocalDate): LocalDayBounds {
  const next = utcMidnight(date.year, date.month, date.day + 1);

  return {
    start: startOfLocalDay(date),
    end: startOfLocalDay({
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
      day: next.getUTCDate(),
    }),
  };
}

// Local midnight is UTC midnight minus the UTC offset of that day. The offset can
// change during the day (daylight saving time), so both offsets of that day are tried,
// and the first instant that already falls on the local day wins. When the clocks
// skip midnight, that instant is 01:00.
function startOfLocalDay(date: LocalDate): Date {
  const midnight = utcMidnight(date.year, date.month, date.day).getTime();
  const offsets = [offsetAt(midnight - HALF_DAY_MS), offsetAt(midnight + HALF_DAY_MS)];

  const candidates = offsets
    .map((offset) => midnight - offset)
    .filter((instant) => isOnLocalDay(new Date(instant), date))
    .sort((a, b) => a - b);

  const first = candidates[0];

  if (first === undefined) {
    throw new Error(`No instant falls on the local day ${JSON.stringify(date)}.`);
  }

  return new Date(first);
}

// How far the local clock is ahead of UTC at the instant (negative in Sao Paulo).
function offsetAt(instantMs: number): number {
  const local = toLocalParts(new Date(instantMs));
  const localMinutes = local.hour * 60 + local.minute;
  const localAsUtc =
    utcMidnight(local.year, local.month, local.day).getTime() + localMinutes * 60_000;
  const wholeMinute = instantMs - (instantMs % 60_000);

  return localAsUtc - wholeMinute;
}

function isOnLocalDay(instant: Date, date: LocalDate): boolean {
  const local = toLocalParts(instant);

  return local.year === date.year && local.month === date.month && local.day === date.day;
}

// Date.UTC reads years 0 to 99 as 1900 to 1999; setUTCFullYear does not.
function utcMidnight(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);

  return date;
}

function daysInMonth(year: number, month: number): number {
  return utcMidnight(year, month + 1, 0).getUTCDate();
}
