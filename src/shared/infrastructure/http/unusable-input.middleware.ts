import type { IncomingMessage, ServerResponse } from 'node:http';

import { RequestValidationError } from './request-validation.error';

// How many levels of lists and objects a body may have. The deepest body a route
// takes, a booking with its guests, has two.
export const MAX_INPUT_DEPTH = 8;

const MESSAGE_BY_FLAW = {
  NESTED_TOO_DEEP: `It is nested more than ${String(MAX_INPUT_DEPTH)} levels deep.`,
  NUL_CHARACTER: 'It has the character U+0000, which no text may have.',
} as const;

export type InputFlaw = keyof typeof MESSAGE_BY_FLAW;

const NUL = '\u0000';

// What is wrong with a value that came in a request, whatever the route does with it.
// It goes through the value with a list of what is left to see, not by calling itself:
// a value nested thousands of levels deep must not end the stack here either.
export function unusableInputIn(value: unknown): InputFlaw | undefined {
  const left: { value: unknown; depth: number }[] = [{ value, depth: 0 }];

  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    if (typeof next.value === 'string' && next.value.includes(NUL)) {
      return 'NUL_CHARACTER';
    }

    if (typeof next.value !== 'object' || next.value === null) {
      continue;
    }

    if (next.depth >= MAX_INPUT_DEPTH) {
      return 'NESTED_TOO_DEEP';
    }

    for (const [name, inner] of Object.entries(next.value)) {
      if (name.includes(NUL)) {
        return 'NUL_CHARACTER';
      }

      left.push({ value: inner, depth: next.depth + 1 });
    }
  }

  return undefined;
}

type ParsedRequest = IncomingMessage & { body?: unknown; query?: unknown };

// After the body is read and before any route sees it. Two things no route can use
// would otherwise become faults of the server: a body nested so deep that validating
// it ends the stack, and the character U+0000, which PostgreSQL stores in no text.
// Both are answered as any other request that is not valid, with 400.
export function refuseUnusableInput(
  request: ParsedRequest,
  _response: ServerResponse,
  next: (error?: unknown) => void,
): void {
  const errors = (['body', 'query'] as const).flatMap((field) => {
    const flaw = unusableInputIn(request[field]);

    return flaw === undefined ? [] : [{ field, code: flaw, message: MESSAGE_BY_FLAW[flaw] }];
  });

  if (errors.length > 0) {
    next(new RequestValidationError(errors));
  } else {
    next();
  }
}
