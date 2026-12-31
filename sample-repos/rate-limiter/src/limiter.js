/**
 * Token bucket rate limiter.
 * BUG: Refill never adds tokens based on elapsed time.
 */
export class TokenBucket {
  constructor({ capacity, refillPerSec, initialTimestampMs = 0 }) {
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
    this.tokens = capacity;
    this.lastRefillMs = initialTimestampMs;
  }

  consume(cost = 1, nowMs = this.lastRefillMs) {
    // BUG: forgets to refill tokens over elapsed time
    if (this.tokens < cost) {
      return { allowed: false, remaining: this.tokens };
    }
    this.tokens -= cost;
    return { allowed: true, remaining: this.tokens };
  }
}
