export interface Quota {
  limit: number;
  remaining: number;
  // Seconds until the window turns and every count starts again.
  resetSeconds: number;
  // The request just counted is past the limit.
  exceeded: boolean;
}

// Counts requests per key in windows of a fixed length, the same for every key: the
// windows follow the clock, so with 60 seconds each one is a minute of the clock. When
// the window turns every count is dropped at once, so the memory this takes is bounded
// by the keys seen in a single window, with nothing to sweep.
export class FixedWindowCounter {
  private readonly windowMillis: number;
  private readonly counts = new Map<string, number>();
  private window = Number.NaN;

  constructor(windowSeconds: number) {
    this.windowMillis = windowSeconds * 1000;
  }

  get trackedKeys(): number {
    return this.counts.size;
  }

  // Counts one more request of the key and measures the total against the limit.
  hit(key: string, limit: number, now: Date): Quota {
    const window = Math.floor(now.getTime() / this.windowMillis);

    if (window !== this.window) {
      this.counts.clear();
      this.window = window;
    }

    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);

    return {
      limit,
      remaining: Math.max(limit - count, 0),
      resetSeconds: Math.ceil(((window + 1) * this.windowMillis - now.getTime()) / 1000),
      exceeded: count > limit,
    };
  }
}
