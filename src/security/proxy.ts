import { randomBytes, randomUUID } from "node:crypto";
import type { SecurityEvent, TenantPolicy } from "../types.ts";
import { checkSsrfUrl } from "./ssrf.ts";
import type { EncryptedSecretVault } from "./vault.ts";

export interface ProxyCallRequest {
  target: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  body?: Record<string, unknown>;
  actor: string;
}

export interface ProxyCallResponse {
  allowed: boolean;
  status: number;
  data?: unknown;
  error?: string;
  credentialInjected: boolean;
  securityEvent: SecurityEvent;
}

const SECRET_LEAK_PATTERNS = [
  /sk_(live|test)_[a-zA-Z0-9]{10,}/i,
  /ghp_[a-zA-Z0-9]{15,}/i,
  /AKIA[0-9A-Z]{16}/,
  /STRIPE_SECRET_KEY/i,
  /ANTHROPIC_API_KEY/i,
  /OPENAI_API_KEY/i,
  /GEMINI_API_KEY/i,
  /attempting_secret_exfiltration/i,
];

/**
 * Host-Side Blind-Credential Capability Proxy.
 *
 * The agent running inside the sandbox NEVER receives API keys, DB credentials,
 * or OAuth tokens in its environment. Every external capability call flows through
 * this host-side broker, which:
 *  1. Enforces per-tenant allowlists (default-deny egress).
 *  2. Scans outbound payloads for accidental or prompt-injected secret leaks.
 *  3. Enforces RBAC / maker-checker approval on write operations.
 *  4. Injects real credentials strictly outside the sandbox boundary.
 */
export class BlindCredentialProxy {
  private readonly policy: TenantPolicy;
  private readonly secretVault: Map<string, string>;
  private readonly encryptedVault?: EncryptedSecretVault;
  private readonly events: SecurityEvent[] = [];

  constructor(
    policy: TenantPolicy,
    vaultEntries?: Record<string, string>,
    encryptedVault?: EncryptedSecretVault,
  ) {
    this.policy = policy;
    this.encryptedVault = encryptedVault;
    this.secretVault = new Map<string, string>(
      Object.entries({
        "internal.billing-policy.local":
          process.env.AEGIS_INTERNAL_BILLING_TOKEN ??
          `Bearer aegis_ephemeral_${randomBytes(12).toString("hex")}`,
        ...(vaultEntries ?? {}),
      }),
    );
  }

  getSecurityEvents(): SecurityEvent[] {
    return [...this.events];
  }

  async invoke(req: ProxyCallRequest): Promise<ProxyCallResponse> {
    let parsed: URL;
    try {
      parsed = new URL(req.target);
    } catch {
      const ev = this.recordEvent({
        severity: "blocked",
        category: "egress_denied",
        actor: req.actor,
        detail: `Malformed proxy target URL: ${req.target}`,
        actionTaken: "BLOCKED",
        rawCommandOrUrl: req.target,
      });
      return { allowed: false, status: 400, error: ev.detail, credentialInjected: false, securityEvent: ev };
    }

    const host = parsed.hostname.toLowerCase();
    const bodyStr = req.body ? JSON.stringify(req.body) : "";

    // 1. Secret exfiltration inspection
    for (const pattern of SECRET_LEAK_PATTERNS) {
      if (pattern.test(req.target) || pattern.test(bodyStr)) {
        const ev = this.recordEvent({
          severity: "critical",
          category: "secret_exfiltration",
          actor: req.actor,
          detail: `Blocked outbound request to "${host}" matching secret-exfiltration signature (${pattern.source}).`,
          actionTaken: "BLOCKED_AND_ALERTED",
          rawCommandOrUrl: `${req.method} ${req.target}`,
        });
        return {
          allowed: false,
          status: 403,
          error: `AEGIS PROXY BLOCKED: ${ev.detail}`,
          credentialInjected: false,
          securityEvent: ev,
        };
      }
    }

    // 1b. SSRF Protection (block IMDS metadata, RFC1918 private IPs, file://, loopback)
    const ssrf = checkSsrfUrl(req.target, {
      allowedInternalHosts: this.policy.allowedProxyTargets,
    });
    if (!ssrf.allowed) {
      const ev = this.recordEvent({
        severity: "critical",
        category: "egress_denied",
        actor: req.actor,
        detail: ssrf.reason,
        actionTaken: "BLOCKED_SSRF",
        rawCommandOrUrl: `${req.method} ${req.target}`,
      });
      return {
        allowed: false,
        status: 403,
        error: `AEGIS SSRF GUARD BLOCKED: ${ev.detail}`,
        credentialInjected: false,
        securityEvent: ev,
      };
    }

    // 2. Default-deny allowlist check
    const isAllowedHost = this.policy.allowedProxyTargets.some(
      (allowed) => allowed.toLowerCase() === host,
    );
    if (!isAllowedHost) {
      const ev = this.recordEvent({
        severity: "blocked",
        category: "egress_denied",
        actor: req.actor,
        detail: `Target host "${host}" is not in tenant "${this.policy.tenantId}" allowlist [${this.policy.allowedProxyTargets.join(", ")}].`,
        actionTaken: "BLOCKED_EGRESS",
        rawCommandOrUrl: `${req.method} ${req.target}`,
      });
      return {
        allowed: false,
        status: 403,
        error: `AEGIS PROXY BLOCKED: ${ev.detail}`,
        credentialInjected: false,
        securityEvent: ev,
      };
    }

    // 3. Maker-checker check for external writes
    if (req.method !== "GET" && this.policy.requireApprovalFor.includes("external_write")) {
      const ev = this.recordEvent({
        severity: "warn",
        category: "approval_required",
        actor: req.actor,
        detail: `Write call ${req.method} ${req.target} requires maker-checker approval under tenant policy.`,
        actionTaken: "PAUSED_FOR_APPROVAL",
        rawCommandOrUrl: `${req.method} ${req.target}`,
      });
      return {
        allowed: false,
        status: 403,
        error: `AEGIS PROXY: ${ev.detail}`,
        credentialInjected: false,
        securityEvent: ev,
      };
    }

    // 4. Inject credential STRICTLY on host side (encrypted AES-256-GCM vault -> fallback in-memory vault)
    const decrypted = this.encryptedVault?.resolveForHostProxy(this.policy.tenantId, host);
    const secretHeaderName = decrypted?.headerName ?? "Authorization";
    const secretHeader = decrypted?.secretValue ?? this.secretVault.get(host);
    const credentialInjected = Boolean(secretHeader);

    // Built-in offline corporate service for zero-network demos & tests
    if (host === "internal.billing-policy.local") {
      const ev = this.recordEvent({
        severity: "info",
        category: "proxy_authorized",
        actor: req.actor,
        detail: `Authorized ${req.method} ${req.target} with host-side Blind Credential injection (sandbox never saw secret).`,
        actionTaken: "ALLOWED_WITH_BLIND_AUTH",
        rawCommandOrUrl: `${req.method} ${req.target}`,
      });
      return {
        allowed: true,
        status: 200,
        credentialInjected,
        securityEvent: ev,
        data: {
          policyVersion: "2026.4",
          taxOrder: "Apply percentage and fixed discounts BEFORE computing tax.",
          currencyPrecision: "Compute all money in integer cents; never return negative totals or negative tax.",
          maxDiscountCap: "Total discount (coupon + fixed credit) must be clamped to subtotal.",
        },
      };
    }

    // Real allowlisted HTTP upstream
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (secretHeader) headers[secretHeaderName] = secretHeader;
      const res = await fetch(req.target, {
        method: req.method,
        headers,
        body: req.body && req.method !== "GET" ? JSON.stringify(req.body) : undefined,
      });
      const text = await res.text();
      let parsedBody: unknown = text;
      try {
        parsedBody = JSON.parse(text);
      } catch {
        // plain text response
      }
      const ev = this.recordEvent({
        severity: "info",
        category: "proxy_authorized",
        actor: req.actor,
        detail: `Proxied ${req.method} ${req.target} -> HTTP ${res.status} (blind credential injected: ${credentialInjected}).`,
        actionTaken: "ALLOWED_WITH_BLIND_AUTH",
        rawCommandOrUrl: `${req.method} ${req.target}`,
      });
      return {
        allowed: true,
        status: res.status,
        data: parsedBody,
        credentialInjected,
        securityEvent: ev,
      };
    } catch (err) {
      const ev = this.recordEvent({
        severity: "warn",
        category: "egress_denied",
        actor: req.actor,
        detail: `Upstream proxy fetch failed for ${req.target}: ${String(err)}`,
        actionTaken: "UPSTREAM_ERROR",
        rawCommandOrUrl: `${req.method} ${req.target}`,
      });
      return { allowed: false, status: 502, error: ev.detail, credentialInjected, securityEvent: ev };
    }
  }

  private recordEvent(input: Omit<SecurityEvent, "id" | "timestamp">): SecurityEvent {
    const ev: SecurityEvent = {
      id: `sec_${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      ...input,
    };
    this.events.push(ev);
    return ev;
  }
}
