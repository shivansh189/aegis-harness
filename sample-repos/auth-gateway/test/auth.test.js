import test from "node:test";
import assert from "node:assert/strict";
import { signToken, verifyBearerToken } from "../src/auth.js";

const SECRET = "unit-test-secret-key";

test("accepts valid non-expired bearer token", () => {
  const token = signToken({ sub: "user_1", exp: 2000 }, SECRET);
  const res = verifyBearerToken(`Bearer ${token}`, SECRET, { nowSec: 1500 });
  assert.equal(res.valid, true);
  assert.equal(res.payload.sub, "user_1");
});

test("rejects tampered token signature", () => {
  const token = signToken({ sub: "user_1", exp: 2000 }, SECRET);
  const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
  const res = verifyBearerToken(`Bearer ${tampered}`, SECRET, { nowSec: 1500 });
  assert.equal(res.valid, false);
});
