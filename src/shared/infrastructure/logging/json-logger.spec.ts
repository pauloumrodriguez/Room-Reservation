import { JsonLogger } from './json-logger';

const NOW = new Date('2030-06-01T12:00:00.123Z');

describe('JsonLogger', () => {
  let lines: string[];
  let logger: JsonLogger;

  const written = (): Record<string, unknown>[] =>
    lines.map((line) => JSON.parse(line) as Record<string, unknown>);

  beforeEach(() => {
    lines = [];
    logger = new JsonLogger({ now: () => NOW }, (line) => lines.push(line));
  });

  it('writes a message as one line of JSON, with when it was written and where', () => {
    logger.log('Nest application successfully started', 'NestApplication');

    expect(lines).toEqual([
      '{"severity":"INFO","time":"2030-06-01T12:00:00.123Z","context":"NestApplication","message":"Nest application successfully started"}\n',
    ]);
  });

  it.each([
    ['log', 'INFO'],
    ['warn', 'WARNING'],
    ['error', 'ERROR'],
    ['fatal', 'CRITICAL'],
    ['debug', 'DEBUG'],
    ['verbose', 'DEBUG'],
  ] as const)('writes what %s receives with the severity %s', (method, severity) => {
    logger[method]('a message', 'Somewhere');

    expect(written()).toEqual([
      { severity, time: NOW.toISOString(), context: 'Somewhere', message: 'a message' },
    ]);
  });

  it('leaves the context out when nobody gave one', () => {
    logger.log('a message');

    expect(written()).toEqual([
      { severity: 'INFO', time: NOW.toISOString(), message: 'a message' },
    ]);
  });

  it('writes the fields of an object as fields of the line', () => {
    logger.log({ traceId: 'abc', status: 200, userId: null }, 'Http');

    expect(written()).toEqual([
      {
        severity: 'INFO',
        time: NOW.toISOString(),
        context: 'Http',
        traceId: 'abc',
        status: 200,
        userId: null,
      },
    ]);
  });

  it('never lets a field replace the severity, the time or the context of the line', () => {
    logger.log({ severity: 'EMERGENCY', time: 'never', context: 'Elsewhere', status: 200 }, 'Http');

    expect(written()).toEqual([
      { severity: 'INFO', time: NOW.toISOString(), context: 'Http', status: 200 },
    ]);
  });

  it('writes an error as its message and its stack', () => {
    const error = new Error('connection refused');

    logger.error(error, 'ProblemDetailsFilter');

    expect(written()).toEqual([
      {
        severity: 'ERROR',
        time: NOW.toISOString(),
        context: 'ProblemDetailsFilter',
        message: 'connection refused',
        stack_trace: error.stack,
      },
    ]);
  });

  it('writes the error among the fields of an object the same way', () => {
    const error = new Error('connection refused');

    logger.error({ traceId: 'abc', status: 500, error }, 'Http');

    expect(written()).toEqual([
      {
        severity: 'ERROR',
        time: NOW.toISOString(),
        context: 'Http',
        traceId: 'abc',
        status: 500,
        message: 'connection refused',
        stack_trace: error.stack,
      },
    ]);
  });

  it('writes the stack Nest passes after the message of an error', () => {
    logger.error('connection refused', 'Error: connection refused\n    at connect (pool.js:1:1)');
    logger.error(
      'connection refused',
      'Error: connection refused\n    at connect (pool.js:1:1)',
      'ExceptionsHandler',
    );

    expect(written()).toEqual([
      {
        severity: 'ERROR',
        time: NOW.toISOString(),
        message: 'connection refused',
        stack_trace: 'Error: connection refused\n    at connect (pool.js:1:1)',
      },
      {
        severity: 'ERROR',
        time: NOW.toISOString(),
        context: 'ExceptionsHandler',
        message: 'connection refused',
        stack_trace: 'Error: connection refused\n    at connect (pool.js:1:1)',
      },
    ]);
  });

  it('keeps each entry in one line, whatever the message holds', () => {
    logger.warn('first line\nsecond line\r\n{"severity":"CRITICAL"}', 'Somewhere');

    expect(lines).toHaveLength(1);
    expect(lines[0]?.match(/\n/g)).toHaveLength(1);
    expect(lines[0]?.endsWith('\n')).toBe(true);
    expect(written()[0]).toMatchObject({
      severity: 'WARNING',
      message: 'first line\nsecond line\r\n{"severity":"CRITICAL"}',
    });
  });

  it.each([
    ['a number', 42, '42'],
    ['nothing', undefined, 'undefined'],
    ['a list', ['a', 1], "[ 'a', 1 ]"],
  ])('writes %s as text', (_case, message, text) => {
    logger.log(message, 'Somewhere');

    expect(written()[0]).toMatchObject({ message: text });
  });

  it('still writes a line for a value JSON cannot hold', () => {
    const circular: Record<string, unknown> = { status: 200 };
    circular.self = circular;

    logger.log({ count: 10n }, 'Somewhere');
    logger.log(circular, 'Somewhere');

    expect(written()).toEqual([
      {
        severity: 'INFO',
        time: NOW.toISOString(),
        context: 'Somewhere',
        message: '{ count: 10n }',
      },
      {
        severity: 'INFO',
        time: NOW.toISOString(),
        context: 'Somewhere',
        message: '<ref *1> { status: 200, self: [Circular *1] }',
      },
    ]);
  });

  it('writes to the standard output, on the clock of the machine, unless told otherwise', () => {
    const write = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const before = Date.now();

    new JsonLogger().log('a message');

    const [line] = write.mock.calls[0] ?? [];
    write.mockRestore();
    const { time } = JSON.parse(String(line)) as { time: string };

    expect(Date.parse(time)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(time)).toBeLessThanOrEqual(Date.now());
  });
});
