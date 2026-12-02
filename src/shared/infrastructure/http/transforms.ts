import { Transform } from 'class-transformer';

// Conversions that run before the validators. Anything they do not expect goes
// through unchanged, so the validators refuse it with a 400.

export const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

// The query string only has text. Boolean('false') is true, so the conversion is explicit.
export const ToBoolean = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => {
    if (value === 'true') {
      return true;
    }

    return value === 'false' ? false : value;
  });

// Only plain digits become a number: Number() would also take '', '0x10' or '1e2'.
export const ToInteger = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
  );
