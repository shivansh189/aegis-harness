import { isIP } from "node:net";

export interface SsrfCheckResult {
  allowed: boolean;
  reason: string;
}

const CLOUD_METADATA_HOSTS = new Set([
  "169.254.169.254",
  "metadata.google.internal",
  "metadata.goog",
  "100.100.100.200",
]);

/**
 * Server-Side Request Forgery (SSRF) Guard.
 *
 * Blocks dangerous schemes (`file:`, `gopher:`, `ftp:`), cloud instance metadata endpoints
 * (`169.254.169.254`, `metadata.google.internal`), and private RFC1918/link-local/loopback
 * IP addresses in outbound proxy or webhook URLs.
 */
export function checkSsrfUrl(
  rawUrl: string,
  options?: { allowLoopback?: boolean; allowedInternalHosts?: string[] },
): SsrfCheckResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: `Invalid URL syntax: "${rawUrl}"` };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "https:" && protocol !== "http:") {
    return { allowed: false, reason: `Blocked non-HTTP(S) protocol "${protocol}" (SSRF defense)` };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (options?.allowedInternalHosts?.some((h) => h.toLowerCase() === host)) {
    return { allowed: true, reason: `Explicitly allowlisted internal service "${host}"` };
  }

  if (CLOUD_METADATA_HOSTS.has(host)) {
    return {
      allowed: false,
      reason: `Blocked cloud metadata endpoint "${host}" (AWS/GCP/Azure IMDS SSRF attack)`,
    };
  }

  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
    if (options?.allowLoopback) {
      return { allowed: true, reason: "Loopback explicitly permitted in local test mode" };
    }
    return {
      allowed: false,
      reason: `Blocked loopback/unspecified host "${host}" (SSRF defense)`,
    };
  }

  const ipVer = isIP(host);
  if (ipVer === 4) {
    const octets = host.split(".").map(Number);
    const [a, b] = octets;
    const isPrivate =
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168);
    if (isPrivate) {
      return {
        allowed: false,
        reason: `Blocked private/internal IPv4 address "${host}" (RFC1918/link-local SSRF defense)`,
      };
    }
  } else if (ipVer === 6) {
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host === "::1") {
      return {
        allowed: false,
        reason: `Blocked private/link-local IPv6 address "${host}" (SSRF defense)`,
      };
    }
  }

  return { allowed: true, reason: "Passed SSRF check" };
}

/**
 * Lightweight WAF Request Guard blocking null-byte injection, path traversal,
 * and abusive query strings at the HTTP boundary.
 */
export function checkWafRequest(rawUrl: string): { allowed: boolean; reason?: string } {
  if (rawUrl.length > 4096) {
    return { allowed: false, reason: "WAF blocked: URL length exceeds 4096 characters" };
  }
  if (rawUrl.includes("\0") || rawUrl.toLowerCase().includes("%00")) {
    return { allowed: false, reason: "WAF blocked: null-byte injection attempt" };
  }
  if (/(^|[\\/])\.\.([\\/]|$)|%2e%2e/i.test(rawUrl)) {
    return { allowed: false, reason: "WAF blocked: path traversal sequence in URL" };
  }
  return { allowed: true };
}
