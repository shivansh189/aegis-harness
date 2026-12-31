import { createHmac } from "node:crypto";

export function signToken(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/**
 * BUG: Accepts invalid signatures due to broken check, ignores exp timestamp,
 * ignores revoked tokens, and does not use timing-safe comparison.
 */
export function verifyBearerToken(header, secret, options = {}) {
  if (!header || !header.startsWith("Bearer ")) {
    return { valid: false, reason: "missing_bearer" };
  }
  const token = header.slice(7);
  const [body, sig] = token.split(".");
  if (!body || !sig) return { valid: false, reason: "malformed" };

  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  // BUG: inverted/broken length-only check instead of signature match
  if (sig.length !== expected.length) {
    return { valid: false, reason: "bad_signature" };
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  return { valid: true, payload };
}
