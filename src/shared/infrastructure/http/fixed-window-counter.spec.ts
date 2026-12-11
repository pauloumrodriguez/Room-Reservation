import { FixedWindowCounter } from './fixed-window-counter';

const START = Date.parse('2030-06-01T12:00:00Z');
const at = (seconds: number): Date => new Date(START + seconds * 1000);

describe('FixedWindowCounter', () => {
  let counter: FixedWindowCounter;

  beforeEach(() => {
    counter = new FixedWindowCounter(60);
  });

  const hits = (key: string, limit: number, times: number, now: Date): void => {
    for (let count = 0; count < times; count += 1) {
      counter.hit(key, limit, now);
    }
  };

  it('counts the first request and says what is left of the limit', () => {
    expect(counter.hit('ana', 120, at(0))).toEqual({
      limit: 120,
      remaining: 119,
      resetSeconds: 60,
      exceeded: false,
    });
  });

  it('counts down with each request', () => {
    hits('ana', 120, 2, at(0));

    expect(counter.hit('ana', 120, at(1))).toMatchObject({ remaining: 117, exceeded: false });
  });

  it('lets the last request of the limit through, with nothing left', () => {
    hits('ana', 3, 2, at(0));

    expect(counter.hit('ana', 3, at(0))).toMatchObject({ remaining: 0, exceeded: false });
  });

  it('refuses every request past the limit, and never says less than nothing is left', () => {
    hits('ana', 3, 3, at(0));

    expect(counter.hit('ana', 3, at(0))).toMatchObject({ remaining: 0, exceeded: true });
    expect(counter.hit('ana', 3, at(59))).toMatchObject({ remaining: 0, exceeded: true });
  });

  it('counts each key on its own', () => {
    hits('ana', 3, 3, at(0));

    expect(counter.hit('bruno', 3, at(0))).toMatchObject({ remaining: 2, exceeded: false });
  });

  it('measures each key against the limit it is given', () => {
    hits('address', 60, 5, at(0));

    expect(counter.hit('user', 120, at(0))).toMatchObject({ limit: 120, remaining: 119 });
    expect(counter.hit('address', 60, at(0))).toMatchObject({ limit: 60, remaining: 54 });
  });

  it.each([
    [0, 60],
    [15, 45],
    [59, 1],
    [59.2, 1],
  ])('at second %d of the window, says it turns in %d seconds', (second, resetSeconds) => {
    expect(counter.hit('ana', 120, at(second))).toMatchObject({ resetSeconds });
  });

  it('starts the count again when the window turns', () => {
    hits('ana', 3, 4, at(30));

    expect(counter.hit('ana', 3, at(60))).toEqual({
      limit: 3,
      remaining: 2,
      resetSeconds: 60,
      exceeded: false,
    });
  });

  it('keeps no key of a window that is over', () => {
    hits('ana', 3, 1, at(0));
    hits('bruno', 3, 1, at(10));

    expect(counter.trackedKeys).toBe(2);

    hits('carla', 3, 1, at(61));

    expect(counter.trackedKeys).toBe(1);
  });
});
