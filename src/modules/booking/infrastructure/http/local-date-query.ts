import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';

import { type LocalDate, parseLocalDate } from '../../domain/building-time';

// ?date=2026-12-01 becomes a LocalDate before the validators run. Anything that is
// not a real day of the calendar goes through unchanged, so IsLocalDate refuses it.
export const ToLocalDate = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (parseLocalDate(value) ?? value) : value,
  );

// The query string only carries texts, so a value with whole numbers in it can only
// come from ToLocalDate.
export const IsLocalDate = (): PropertyDecorator =>
  ValidateBy({
    name: 'isLocalDate',
    validator: {
      validate: (value: unknown) => isLocalDate(value),
      defaultMessage: (args) =>
        `${args?.property ?? 'date'} must be a real date in the YYYY-MM-DD format`,
    },
  });

function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const { year, month, day } = value as Partial<Record<keyof LocalDate, unknown>>;

  return [year, month, day].every((part) => Number.isInteger(part));
}
