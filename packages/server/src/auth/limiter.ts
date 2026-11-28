// Counts failures per key inside a time window. Used to slow down password guessing.
export class FailureLimiter {
  private fails = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private max: number,
    private windowMs: number,
    private now: () => number = Date.now,
  ) {}

  /** 0 if the key may try; otherwise the seconds until it may. */
  retryAfterSeconds(key: string): number {
    const e = this.fails.get(key);
    if (!e) return 0;
    if (e.resetAt <= this.now()) {
      this.fails.delete(key);
      return 0;
    }
    return e.count >= this.max ? Math.ceil((e.resetAt - this.now()) / 1000) : 0;
  }

  recordFailure(key: string): void {
    const e = this.fails.get(key);
    if (!e || e.resetAt <= this.now()) {
      this.fails.set(key, { count: 1, resetAt: this.now() + this.windowMs });
    } else {
      e.count++;
    }
  }

  reset(key: string): void {
    this.fails.delete(key);
  }
}
