import test from "node:test";
import assert from "node:assert/strict";
import { TokenBucket } from "../src/limiter.js";

test("consumes tokens and refills over elapsed seconds", () => {
  const bucket = new TokenBucket({ capacity: 10, refillPerSec: 2, initialTimestampMs: 0 });
  assert.equal(bucket.consume(8, 0).allowed, true);
  assert.equal(bucket.consume(5, 0).allowed, false);
  // After 2 seconds -> +4 tokens (2 + 4 = 6)
  const res = bucket.consume(5, 2000);
  assert.equal(res.allowed, true);
  assert.equal(res.remaining, 1);
});
