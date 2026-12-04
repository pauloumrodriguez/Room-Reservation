import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';

// Date and time with an offset (Z or ±hh:mm), seconds and fraction optional.
const INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|([+-])(\d{2}):(\d{2}))$/;

// Reads "2026-12-01T09:00:00-03:00" as an instant. A text without an offset, or with a
// part the calendar or the clock does not have, gives undefined: Date.parse would read
// 2026-02-30 as March 2, and a time without an offset in the server's time zone.
export function parseInstant(text: string): Date | undefined {
  const match = INSTANT.exec(text);

  if (match === null) {
    return undefined;
  }

  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const second = Number(match[6] ?? '0');
  const milliseconds = Math.round(Number(match[7] ?? '0') * 1000);
  const asWritten = new Date(Date.UTC(year, month - 1, day, hour, minute, second, milliseconds));

  // Date.UTC rolls an impossible value over (February 30 becomes March 2), so the parts
  // must read back the same.
  const isReal =
    asWritten.getUTCFullYear() === year &&
    asWritten.getUTCMonth() === month - 1 &&
    asWritten.getUTCDate() === day &&
    asWritten.getUTCHours() === hour &&
    asWritten.getUTCMinutes() === minute &&
    asWritten.getUTCSeconds() === second;
  const offsetMinutes = offsetMinutesOf(match);

  if (!isReal || offsetMinutes === undefined) {
    return undefined;
  }

  return new Date(asWritten.getTime() - offsetMinutes * 60 * 1000);
}

function offsetMinutesOf(match: RegExpExecArray): number | undefined {
  if (match[8] === 'Z') {
    return 0;
  }

  const hours = Number(match[10]);
  const minutes = Number(match[11]);

  if (hours > 23 || minutes > 59) {
    return undefined;
  }

  return (match[9] === '-' ? -1 : 1) * (hours * 60 + minutes);
}

// A text with a valid instant becomes a Date before the validators run. Anything else
// goes through unchanged, so IsInstant refuses it.
export const ToInstant = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (parseInstant(value) ?? value) : value,
  );

// JSON has no dates, so a Date here can only come from ToInstant.
export const IsInstant = (): PropertyDecorator =>
  ValidateBy({
    name: 'isInstant',
    validator: {
      validate: (value: unknown) => value instanceof Date,
      defaultMessage: (args) =>
        `${args?.property ?? 'value'} must be an ISO 8601 date and time with an offset, such as 2026-12-01T09:00:00-03:00`,
    },
  });
