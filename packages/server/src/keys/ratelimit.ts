export type TakeResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Token bucket: a bucket holds up to `capacity` tokens and refills at `refillPerSecond`.
 * A request spends tokens (we charge one per event), so short bursts are fine
 * but a sustained flood above the refill rate gets rejected.
 */
export class TokenBucketLimiter {
  private buckets = new Map<string, { tokens: number; updatedAt: number }>();

  constructor(
    readonly capacity: number,
    readonly refillPerSecond: number,
    private now: () => number = Date.now,
  ) {}

  take(key: string, cost: number): TakeResult {
    // A cost above capacity could never succeed, so it is clamped: it drains a full bucket instead.
    const c = Math.min(cost, this.capacity);
    const t = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, updatedAt: t };
      this.buckets.set(key, b);
    } else {
      b.tokens = Math.min(this.capacity, b.tokens + ((t - b.updatedAt) / 1000) * this.refillPerSecond);
      b.updatedAt = t;
    }
    if (b.tokens >= c) {
      b.tokens -= c;
      return { allowed: true };
    }
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((c - b.tokens) / this.refillPerSecond)) };
  }
}
