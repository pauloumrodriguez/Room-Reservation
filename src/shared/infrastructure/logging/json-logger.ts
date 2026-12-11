import { inspect } from 'node:util';

import type { LoggerService } from '@nestjs/common';

import type { Clock } from '../../application/clock';

type Severity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
type Fields = Record<string, unknown>;

// What the logger writes itself: a field of the same name never replaces it.
const OWN_FIELDS = new Set(['severity', 'time', 'context']);
const STACK = /\n\s+at /;

// The logger of production. Each entry is one line of JSON on the standard output, with
// the names Cloud Logging reads on its own: severity, time, message and stack_trace.
// It writes what it is given and nothing else, so what must never reach a log (a body,
// a token, a password) is kept out by whoever calls it.
export class JsonLogger implements LoggerService {
  constructor(
    private readonly clock: Clock = { now: () => new Date() },
    private readonly write: (line: string) => void = (line) => {
      process.stdout.write(line);
    },
  ) {}

  log(message: unknown, ...optional: unknown[]): void {
    this.entry('INFO', message, optional);
  }

  warn(message: unknown, ...optional: unknown[]): void {
    this.entry('WARNING', message, optional);
  }

  error(message: unknown, ...optional: unknown[]): void {
    this.entry('ERROR', message, optional);
  }

  fatal(message: unknown, ...optional: unknown[]): void {
    this.entry('CRITICAL', message, optional);
  }

  debug(message: unknown, ...optional: unknown[]): void {
    this.entry('DEBUG', message, optional);
  }

  verbose(message: unknown, ...optional: unknown[]): void {
    this.entry('DEBUG', message, optional);
  }

  private entry(severity: Severity, message: unknown, optional: unknown[]): void {
    const { context, stack } = contextAndStackIn(optional);
    const head = {
      severity,
      time: this.clock.now().toISOString(),
      ...(context === undefined ? {} : { context }),
    };

    this.write(`${serialize(head, message, stack)}\n`);
  }
}

// Nest passes the context last, and the stack of an error between the message and the
// context. With one value alone, only its shape tells which of the two it is.
function contextAndStackIn(optional: unknown[]): { context?: string; stack?: string } {
  const strings = optional.filter((each): each is string => typeof each === 'string');
  const last = strings.at(-1);

  if (last === undefined) {
    return {};
  }

  if (strings.length === 1) {
    return STACK.test(last) ? { stack: last } : { context: last };
  }

  return { context: last, ...(strings[0] === undefined ? {} : { stack: strings[0] }) };
}

// JSON.stringify escapes every line break, so an entry is one line whatever it holds.
// A value JSON cannot hold, such as a bigint or an object that contains itself, is
// written as the text Node would print for it: the logger never throws.
function serialize(head: Fields, message: unknown, stack: string | undefined): string {
  try {
    return JSON.stringify({ ...head, ...fieldsOf(message, stack) });
  } catch {
    return JSON.stringify({ ...head, message: inspect(message) });
  }
}

function fieldsOf(message: unknown, stack: string | undefined): Fields {
  if (message instanceof Error) {
    return faultOf(message);
  }

  if (typeof message === 'object' && message !== null && !Array.isArray(message)) {
    const { error, ...fields } = Object.fromEntries(
      Object.entries(message).filter(([name]) => !OWN_FIELDS.has(name)),
    );

    return error instanceof Error ? { ...fields, ...faultOf(error) } : { ...fields, error };
  }

  return {
    message: typeof message === 'string' ? message : inspect(message),
    ...(stack === undefined ? {} : { stack_trace: stack }),
  };
}

function faultOf(error: Error): Fields {
  return { message: error.message, stack_trace: error.stack };
}
