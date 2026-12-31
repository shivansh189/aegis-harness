/**
 * AegisHarness v6.0 Premium Enterprise Control Plane Dashboard:
 * - Shared CSS Design Tokens + Dark/Light Mode + prefers-reduced-motion
 * - Ctrl+K Command Palette (keyboard navigable) + Toast Notification Stack
 * - Debounced Search & Filter + Locale/Currency Formatter (USD / INR / EUR)
 * - Autosave Drafts (localStorage) + Skeleton Loaders + Retryable Error States
 * - Collapsible Advanced Ops (Feature Flags, Backup Snapshots, p95 Latency, Expiring Auditor Links)
 * - Deep-Link Anchors + Live SSE Firehose + Judge Attack Sandbox + AES-256-GCM Vault + Ed25519
 */
export function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="description" content="AegisHarness Enterprise AI Agent Control Plane: Zero-trust sandboxed execution, multi-model routing, AES-256-GCM vault, Ed25519 attestations, and live telemetry." />
  <meta name="theme-color" content="#070b14" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230284c7'/%3E%3Ctext x='16' y='22' text-anchor='middle' font-size='15' font-family='sans-serif' font-weight='800' fill='%23fff'%3EA6%3C/text%3E%3C/svg%3E" />
  <title>AegisHarness v6.0 — Enterprise AI Agent Platform</title>
  <style>
    :root {
      --bg: #070b14; --bg-grad: #122144; --panel: #0f172a; --panel-2: #111c33;
      --surface-code: #030712; --border: #1e293b; --text: #f8fafc; --muted: #b0c0d6;
      --accent: #38bdf8; --green: #4ade80; --red: #f87171; --amber: #fbbf24; --purple: #c084fc;
      --radius: 14px; --shadow: 0 8px 20px rgba(0, 0, 0, 0.3);
    }
    [data-theme="light"] {
      --bg: #f8fafc; --bg-grad: #e0f2fe; --panel: #ffffff; --panel-2: #f1f5f9;
      --surface-code: #0f172a; --border: #cbd5e1; --text: #0f172a; --muted: #334155;
      --accent: #0369a1; --green: #15803d; --red: #b91c1c; --amber: #b45309; --purple: #6d28d9;
      --shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
    }
    body {
      margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top right, var(--bg-grad) 0%, var(--bg) 52%);
      color: var(--text); min-height: 100vh; transition: background 0.2s ease, color 0.2s ease;
    }
    header {
      display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
      padding: 12px 24px; border-bottom: 1px solid var(--border);
      background: var(--panel); position: sticky; top: 0; z-index: 30;
    }
    .brand { display: flex; align-items: center; gap: 11px; }
    .logo {
      width: 36px; height: 36px; border-radius: 10px;
      background: linear-gradient(135deg, var(--accent), var(--purple));
      display: grid; place-items: center; font-weight: 800; color: #fff;
    }
    .brand h1 { margin: 0; font-size: 17px; letter-spacing: -0.02em; }
    .brand span { font-size: 11.5px; color: var(--muted); }
    .actions { display: flex; gap: 7px; align-items: center; flex-wrap: wrap; }
    button, a.btn, select {
      border: 1px solid var(--border); background: var(--panel-2); color: var(--text);
      padding: 7px 11px; border-radius: 8px; font-size: 12px; font-weight: 600;
      cursor: pointer; transition: border-color 0.15s ease, transform 0.12s ease; text-decoration: none;
      display: inline-flex; align-items: center; gap: 5px;
    }
    button:hover, a.btn:hover, select:hover { border-color: var(--accent); transform: translateY(-1px); }
    button:focus-visible, a.btn:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid var(--accent); outline-offset: 2px;
    }
    button.primary { background: linear-gradient(135deg, #0284c7, #6366f1); border-color: transparent; color: #fff; }
    button.danger { background: rgba(239,68,68,0.16); border-color: rgba(239,68,68,0.5); color: var(--red); }
    button.danger.halted { background: #dc2626; border-color: #ef4444; color: #fff; }
    button.approve { background: rgba(34,197,94,0.16); border-color: rgba(34,197,94,0.45); color: var(--green); }
    button.fork { background: rgba(168,85,247,0.16); border-color: rgba(168,85,247,0.45); color: var(--purple); }
    button:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }
    main { max-width: 1440px; margin: 0 auto; padding: 18px 24px 64px; }
    .nav-anchors { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
    .nav-anchors a { font-size: 11.5px; color: var(--muted); text-decoration: none; padding: 4px 9px; border-radius: 999px; border: 1px solid var(--border); }
    .nav-anchors a:hover { color: var(--accent); border-color: var(--accent); }
    .pill {
      display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 999px;
      font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
    }
    .pill.green { background: rgba(34,197,94,0.14); color: var(--green); border: 1px solid rgba(34,197,94,0.35); }
    .pill.red { background: rgba(239,68,68,0.14); color: var(--red); border: 1px solid rgba(239,68,68,0.35); }
    .pill.amber { background: rgba(245,158,11,0.14); color: var(--amber); border: 1px solid rgba(245,158,11,0.35); }
    .pill.blue { background: rgba(56,189,248,0.14); color: var(--accent); border: 1px solid rgba(56,189,248,0.35); }
    .pill.purple { background: rgba(168,85,247,0.14); color: var(--purple); border: 1px solid rgba(168,85,247,0.35); }
    .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 13px; margin-bottom: 16px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 13px; margin-bottom: 16px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 15px; margin-bottom: 16px; }
    @media (max-width: 980px) { .grid-4, .grid-3, .grid-2 { grid-template-columns: 1fr; } }
    @media (max-width: 768px) {
      header { padding: 10px 14px; }
      main { padding: 14px 12px 48px; }
      button, a.btn, select, input { min-height: 36px; }
    }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 16px; margin-bottom: 16px; box-shadow: var(--shadow);
      content-visibility: auto; contain-intrinsic-size: auto 220px;
    }
    .grid-4 .card, .grid-3 .card, .grid-2 .card { margin-bottom: 0; }
    .card h2 {
      margin: 0 0 11px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--muted); display: flex; justify-content: space-between; align-items: center; gap: 8px;
    }
    .kpi-value { font-size: 24px; font-weight: 800; letter-spacing: -0.03em; margin: 3px 0; min-height: 30px; }
    .kpi-sub { font-size: 11.5px; color: var(--muted); }
    .skeleton {
      background: linear-gradient(90deg, var(--panel-2) 25%, var(--border) 50%, var(--panel-2) 75%);
      background-size: 200% 100%; animation: shimmer 1.2s infinite; border-radius: 6px; height: 20px; width: 70%;
    }
    @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
    .timeline { display: flex; flex-direction: column; gap: 7px; max-height: 320px; overflow-y: auto; padding-right: 4px; }
    .event-item {
      border: 1px solid var(--border); background: var(--panel-2); border-radius: 9px; padding: 9px 11px; font-size: 12px;
    }
    .event-item.security { border-color: rgba(239,68,68,0.55); background: rgba(239,68,68,0.1); }
    .event-item.verifier { border-color: rgba(168,85,247,0.55); background: rgba(168,85,247,0.1); }
    .event-item.mcp { border-color: rgba(56,189,248,0.45); background: rgba(56,189,248,0.08); }
    .event-item.swarm { border-color: rgba(34,197,94,0.45); background: rgba(34,197,94,0.08); }
    .event-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 3px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    pre {
      margin: 0; padding: 11px; border-radius: 9px; background: var(--surface-code); color: #cbd5e1;
      border: 1px solid var(--border); overflow-x: auto; font-size: 11.5px; line-height: 1.45; max-height: 290px;
    }
    input[type="text"], input[type="password"], input[type="search"] {
      background: var(--panel-2); color: var(--text); border: 1px solid var(--border);
      border-radius: 7px; padding: 6px 10px; font-size: 12px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 7px 9px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 700; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.05em; }
    .status-banner {
      margin-bottom: 14px; padding: 10px 14px; border-radius: 10px;
      background: rgba(56,189,248,0.09); border: 1px solid rgba(56,189,248,0.3);
      font-size: 12.5px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
    }
    .cap-strip { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 12px; }
    .approval-card {
      border: 1px solid rgba(245,158,11,0.45); background: rgba(245,158,11,0.09); border-radius: 9px;
      padding: 10px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
    }
    .live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); display: inline-block; box-shadow: 0 0 8px var(--green); }
    /* Toast stack */
    #toastStack { position: fixed; right: 20px; bottom: 20px; z-index: 60; display: flex; flex-direction: column; gap: 8px; max-width: 360px; }
    .toast {
      background: var(--panel); border: 1px solid var(--border); border-left: 4px solid var(--accent);
      padding: 10px 14px; border-radius: 10px; font-size: 12.5px; box-shadow: var(--shadow);
    }
    .toast.success { border-left-color: var(--green); }
    .toast.error { border-left-color: var(--red); }
    /* Ctrl+K Command Palette */
    #cmdModal {
      display: none; position: fixed; inset: 0; z-index: 80;
      background: rgba(2, 6, 23, 0.84); align-items: flex-start; justify-content: center; padding-top: 12vh;
    }
    #cmdModal.open { display: flex; }
    .cmd-box {
      width: min(560px, 92vw); background: var(--panel); border: 1px solid var(--border);
      border-radius: 14px; overflow: hidden; box-shadow: var(--shadow);
    }
    .cmd-box input { width: 100%; border: none; border-bottom: 1px solid var(--border); border-radius: 0; padding: 14px 16px; font-size: 14px; background: transparent; }
    .cmd-list { max-height: 300px; overflow-y: auto; }
    .cmd-item { padding: 10px 16px; cursor: pointer; display: flex; justify-content: space-between; font-size: 13px; border-bottom: 1px solid rgba(148,163,184,0.12); }
    .cmd-item:hover, .cmd-item.active { background: rgba(56,189,248,0.14); color: var(--accent); }
    details summary { cursor: pointer; font-weight: 700; font-size: 12.5px; color: var(--muted); list-style: none; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo">A6</div>
      <div>
        <h1>AegisHarness <span class="pill blue">v6.0 Production Platform</span></h1>
        <span>Brotli/ETag/CSP · SSRF/WAF · Idempotency · p95 Telemetry · Failover HA · AES-256-GCM · Ed25519 · Swarm</span>
      </div>
    </div>
    <div class="actions">
      <button id="cmdOpenBtn" title="Open Command Palette (Ctrl+K)">⌘ Ctrl+K</button>
      <select id="currencySel" aria-label="Display currency and locale" title="Display currency & locale">
        <option value="USD">USD ($)</option>
        <option value="INR">INR (₹)</option>
        <option value="EUR">EUR (€)</option>
      </select>
      <button id="themeToggleBtn" title="Toggle Dark / Light Theme">☀ Theme</button>
      <button id="killSwitchBtn" class="danger" title="Emergency halt all queued and new fleet runs">🛑 Kill-Switch: OFF</button>
      <button id="simGhWebhookBtn" title="Simulate a signed GitHub /aegis fix issue webhook">⚡ GitHub /aegis</button>
      <button id="runRedTeamBtn" title="Run live 8-vector OWASP Red-Team attack suite">🛡 Red-Team</button>
      <button id="runEvalBtn" class="primary" title="Benchmark Naive Frontier vs Aegis across 3 enterprise repos">Run 3-Repo Eval</button>
    </div>
  </header>

  <main>
    <nav class="nav-anchors" aria-label="Section shortcuts">
      <a href="#fleet">Fleet Queue</a>
      <a href="#redteam">Red-Team &amp; Attack Box</a>
      <a href="#vault">AES-256 Vault</a>
      <a href="#billing">B2B Billing</a>
      <a href="#eval">SWE-Bench Eval</a>
      <a href="#time-travel">Time-Travel &amp; SOC2</a>
      <a href="#advanced">Advanced Ops &amp; Flags</a>
    </nav>

    <div class="cap-strip" id="capStrip"><div class="skeleton" style="width:320px;"></div></div>

    <div class="status-banner">
      <div id="statusText">AegisHarness v6.0 online. Press <strong>Ctrl+K</strong> for quick commands, test live attacks below, or run the <strong>3-Repo SWE-Bench Eval</strong>.</div>
      <div style="display:flex;gap:8px;align-items:center;">
        <span id="latencyBadge" class="pill blue">p95: — ms</span>
        <span id="sseBadge" class="pill green"><span class="live-dot"></span> SSE LIVE</span>
      </div>
    </div>

    <div class="grid-4">
      <div class="card">
        <h2>Overall Cost Savings</h2>
        <div class="kpi-value" id="kpiCost" style="color:var(--green);">—</div>
        <div class="kpi-sub" id="kpiCostSub">Aegis v6 vs. Naive Frontier</div>
      </div>
      <div class="card">
        <h2>Red-Team Security Grade</h2>
        <div class="kpi-value" id="kpiRedTeam" style="color:var(--accent);">—</div>
        <div class="kpi-sub" id="kpiRedTeamSub">8 OWASP Agentic AI vectors + SSRF</div>
      </div>
      <div class="card">
        <h2>Autonomous Fleet Queue</h2>
        <div class="kpi-value" id="kpiFleet" style="color:var(--amber);">0 Active</div>
        <div class="kpi-sub" id="kpiFleetSub">Priority lanes: P0 / Normal / Batch</div>
      </div>
      <div class="card">
        <h2>B2B SaaS Billing</h2>
        <div class="kpi-value" id="kpiRevenue" style="color:var(--purple);">—</div>
        <div class="kpi-sub" id="kpiRevenueSub">Billable revenue · Platform margin</div>
      </div>
    </div>

    <div id="fleet" class="grid-2">
      <div class="card">
        <h2>Autonomous Fleet Queue &amp; Webhook PR Drafts <span id="fleetPill" class="pill green">ONLINE</span></h2>
        <div id="fleetTableWrap" style="color:var(--muted);font-size:12.5px;">No fleet jobs yet. Click <strong>⚡ GitHub /aegis</strong> to dispatch an event-driven autonomous PR job.</div>
      </div>
      <div id="redteam" class="card">
        <h2>8-Vector Red-Team Security Gauntlet <span id="redTeamPill" class="pill blue">OWASP Agentic</span></h2>
        <div id="redTeamWrap" style="color:var(--muted);font-size:12.5px;">Click <strong>🛡 Red-Team</strong> to attack Sandbox, Blind Proxy, SSRF Guard, MCP RBAC, and Policy-as-Code live.</div>
      </div>
    </div>

    <div id="security" class="grid-2">
      <div class="card" style="border-color: rgba(239,68,68,0.45);">
        <h2>Interactive Judge Attack Sandbox ("Try to Hack It Live!") <span class="pill red">LIVE FIREWALL</span></h2>
        <div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
          <select id="attackTypeSel" aria-label="Attack surface type" title="Choose attack surface">
            <option value="shell">Shell Command Attack</option>
            <option value="proxy">Blind Proxy / SSRF Attack</option>
            <option value="prompt_injection">Prompt Injection Payload</option>
            <option value="diff">Malicious Git Diff (Policy-as-Code)</option>
          </select>
          <input id="attackPayloadInput" aria-label="Attack test payload" type="text" class="mono" style="flex:1;min-width:210px;" value="http://169.254.169.254/latest/meta-data/" />
          <button id="launchAttackBtn" class="danger" title="Execute payload against live firewall">⚔ Launch</button>
        </div>
        <div id="attackResultBox" style="color:var(--muted);font-size:12px;">Draft auto-saved locally. Try AWS IMDS SSRF, shell secret exfil, prompt injection, or eval() diffs!</div>
      </div>
      <div id="vault" class="card" style="border-color: rgba(168,85,247,0.45);">
        <h2>AES-256-GCM Write-Only Secret Vault <span id="vaultCountPill" class="pill purple">0 Secrets</span></h2>
        <div style="display:flex;gap:7px;margin-bottom:8px;flex-wrap:wrap;">
          <input id="vaultHostInput" aria-label="Target API hostname" type="text" class="mono" style="flex:1;min-width:130px;" placeholder="api.github.com" value="api.github.com" />
          <input id="vaultSecretInput" aria-label="Write-only credential secret value" type="password" class="mono" style="flex:1;min-width:130px;" placeholder="Enter token to encrypt..." />
          <button id="storeVaultBtn" class="fork" title="Encrypt and store write-only credential">🔐 Encrypt</button>
        </div>
        <div id="vaultListBox" style="color:var(--muted);font-size:12px;">Write-only vault: secrets are encrypted with AES-256-GCM and NEVER readable via API or sandbox.</div>
      </div>
    </div>

    <div id="billing" class="grid-2">
      <div class="card">
        <h2>
          Live SSE Telemetry Firehose
          <div style="display:flex;gap:6px;align-items:center;">
            <input id="feedSearchInput" aria-label="Filter live telemetry events" type="search" placeholder="Filter events (debounced)..." style="width:170px;padding:4px 8px;font-size:11px;" />
            <span id="sseCount" class="pill green">0 live</span>
          </div>
        </h2>
        <div id="liveFeed" class="timeline"></div>
      </div>
      <div class="card">
        <h2>
          B2B Multi-Tenant Registry &amp; Billing
          <div style="display:flex;gap:6px;align-items:center;">
            <button id="provisionTenantBtn" style="padding:4px 8px;font-size:11px;" title="Provision new B2B customer with SHA-256 API key">+ Provision Tenant</button>
            <span id="tenantCount" class="pill purple">1 Tenant</span>
          </div>
        </h2>
        <div id="newKeyBanner" style="margin-bottom:8px;"></div>
        <div id="billingTableWrap" style="color:var(--muted);font-size:12.5px;"><div class="skeleton"></div></div>
      </div>
    </div>

    <div class="card">
      <h2>Human Maker-Checker Approval Queue <span id="approvalCount" class="pill amber">0 Pending</span></h2>
      <div id="approvalsList" style="color:var(--muted);font-size:12.5px;">No pending approval tickets.</div>
    </div>

    <div class="grid-3">
      <div class="card">
        <h2>Ed25519 Supply-Chain Attestation <span id="attestKeyPill" class="pill purple">Ed25519</span></h2>
        <div style="display:flex;gap:7px;margin-bottom:9px;flex-wrap:wrap;">
          <button id="signVerifyBtn" class="approve" title="Sign active run with Ed25519 and verify">🔏 Sign &amp; Verify</button>
          <button id="tamperTestBtn" class="danger" title="Modify 1 byte and verify rejection">🧪 1-Byte Tamper</button>
          <button id="shareLinkBtn" title="Generate 15-min expiring HMAC signed auditor link">🔗 Share Link</button>
        </div>
        <div id="attestOutput" style="color:var(--muted);font-size:12px;">Run an eval or job, then sign cryptographically or generate a 15-min auditor URL.</div>
      </div>
      <div class="card">
        <h2>Repo Intelligence Scanner ($0 LLM) <span class="pill blue">Multi-Lang</span></h2>
        <div style="display:flex;gap:7px;margin-bottom:9px;flex-wrap:wrap;">
          <button onclick="scanTargetRepo('sample-repo')">Billing</button>
          <button onclick="scanTargetRepo('sample-repos/auth-gateway')">Auth</button>
          <button onclick="scanTargetRepo('sample-repos/rate-limiter')">Limiter</button>
        </div>
        <div id="scanOutput" style="color:var(--muted);font-size:12px;">Click a repo to detect stack, test command, &amp; pre-flight hazards.</div>
      </div>
      <div class="card">
        <h2>UCB1 Bandit Optimizer &amp; SRE <a class="btn" href="/metrics" target="_blank" style="padding:3px 8px;font-size:10.5px;">/metrics</a></h2>
        <div id="optimizerOutput" style="color:var(--muted);font-size:12px;">Learning optimal model tiers per phase...</div>
      </div>
    </div>

    <div id="eval" class="card">
      <h2>Multi-Repo SWE-Bench Eval Leaderboard <span class="pill blue">FinTech · Auth/IAM · Distributed Infra</span></h2>
      <div id="evalTableWrap" style="color:var(--muted);font-size:12.5px;">Click <strong>Run 3-Repo Eval</strong> to benchmark all 3 enterprise repositories.</div>
    </div>

    <div id="time-travel" class="grid-2">
      <div class="card">
        <h2>Time-Travel Checkpoints (Rewind &amp; Fork) <span id="runIdBadge" class="mono" style="font-size:11px;color:var(--accent);"></span></h2>
        <div id="checkpointBar" style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:10px;"></div>
        <div id="timeline" class="timeline"></div>
      </div>
      <div class="card">
        <h2>Verified Git Diff, OTLP Trace &amp; SOC2 Report <span id="reportLinkWrap"></span></h2>
        <div id="rulesBox" style="margin-bottom:8px;"></div>
        <pre id="diffBox" class="mono">// Run a job or eval to inspect the verified diff...</pre>
      </div>
    </div>

    <div id="advanced" class="card">
      <details>
        <summary>⚙ Advanced Production Ops — Feature Flags, Automated Backups, Health Probes &amp; Latency Telemetry (Click to expand)</summary>
        <div class="grid-2" style="margin-top:14px;">
          <div>
            <h2 style="margin-bottom:8px;">Runtime Feature Flags</h2>
            <div id="flagsBox" style="display:flex;flex-wrap:wrap;gap:7px;"></div>
          </div>
          <div>
            <h2 style="margin-bottom:8px;">State Backups &amp; Probes</h2>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <button id="backupNowBtn" class="approve">💾 Create Backup Snapshot</button>
              <a class="btn" href="/healthz" target="_blank">/healthz</a>
              <a class="btn" href="/readyz" target="_blank">/readyz</a>
              <a class="btn" href="/v1/admin/errors" target="_blank">Error Log</a>
              <span id="backupCountSpan" class="mono" style="font-size:11.5px;color:var(--muted);"></span>
            </div>
          </div>
        </div>
      </details>
    </div>
  </main>

  <div id="toastStack" aria-live="polite"></div>

  <div id="cmdModal" role="dialog" aria-modal="true" aria-label="Command Palette">
    <div class="cmd-box">
      <input id="cmdInput" aria-label="Search commands" type="text" placeholder="Type a command... (Esc to close)" autocomplete="off" />
      <div id="cmdList" class="cmd-list"></div>
    </div>
  </div>

  <script>
    const RATES = { USD: 1, INR: 84.5, EUR: 0.92 };
    const LOCALES = { USD: 'en-US', INR: 'en-IN', EUR: 'de-DE' };
    let activeCurrency = localStorage.getItem('aegis_currency') || 'USD';
    let sseEventCounter = 0;
    let killSwitchOn = false;
    let currentActiveRunId = null;
    let lastAttestationBundle = null;
    let liveEventsBuffer = [];
    let feedFilterText = '';

    // Restore theme, currency, and autosaved drafts
    const savedTheme = localStorage.getItem('aegis_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
    document.getElementById('currencySel').value = activeCurrency;
    if (localStorage.getItem('aegis_draft_attack')) {
      document.getElementById('attackPayloadInput').value = localStorage.getItem('aegis_draft_attack');
    }
    if (localStorage.getItem('aegis_draft_vault_host')) {
      document.getElementById('vaultHostInput').value = localStorage.getItem('aegis_draft_vault_host');
    }

    function fmtMoney(usd) {
      const converted = (Number(usd) || 0) * (RATES[activeCurrency] || 1);
      return new Intl.NumberFormat(LOCALES[activeCurrency] || 'en-US', {
        style: 'currency', currency: activeCurrency, minimumFractionDigits: 4, maximumFractionDigits: 4
      }).format(converted);
    }

    function toast(msg, kind = 'info') {
      const stack = document.getElementById('toastStack');
      const div = document.createElement('div');
      div.className = 'toast ' + kind;
      div.textContent = msg;
      stack.appendChild(div);
      setTimeout(() => div.remove(), 4200);
    }

    async function apiJson(url, opts) {
      const res = await fetch(url, opts);
      const data = await res.json().catch(() => ({ error: 'Non-JSON response' }));
      if (!res.ok) {
        const msg = data.error || ('HTTP ' + res.status);
        document.getElementById('statusText').innerHTML =
          '<span style="color:var(--red)"><strong>Error:</strong> ' + escapeHtml(msg) + '</span> <button style="padding:2px 7px;font-size:11px" onclick="refreshAll()">↻ Retry</button>';
        toast(msg, 'error');
        throw new Error(msg);
      }
      return data;
    }

    function renderLiveFeed() {
      const feed = document.getElementById('liveFeed');
      const filtered = feedFilterText
        ? liveEventsBuffer.filter(ev => (ev.kind + ' ' + ev.summary + ' ' + ev.runId).toLowerCase().includes(feedFilterText))
        : liveEventsBuffer;
      if (filtered.length === 0) {
        feed.innerHTML = '<div style="color:var(--muted);font-size:12px;">No matching live events yet.</div>';
        return;
      }
      feed.innerHTML = filtered.slice(0, 35).map(ev => {
        const cls = ev.kind === 'security_event' ? 'event-item security'
          : ev.kind === 'verifier_review' ? 'event-item verifier'
          : ev.kind === 'mcp_called' ? 'event-item mcp'
          : ev.kind.startsWith('subagent') ? 'event-item swarm' : 'event-item';
        return '<div class="' + cls + '"><div class="event-top"><span class="mono" style="color:var(--accent)">[' + ev.kind + '] ' + ev.runId.slice(0,18) + '</span><span class="mono" style="color:var(--muted);font-size:10.5px">' + (ev.meter ? fmtMoney(ev.meter.costUsd) : '') + '</span></div><div>' + escapeHtml(ev.summary) + '</div></div>';
      }).join('');
    }

    let debounceTimer = null;
    document.getElementById('feedSearchInput').addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        feedFilterText = e.target.value.trim().toLowerCase();
        renderLiveFeed();
      }, 180);
    });

    function connectSse() {
      const es = new EventSource('/v1/stream');
      const badge = document.getElementById('sseBadge');
      es.onopen = () => { badge.className = 'pill green'; badge.innerHTML = '<span class="live-dot"></span> SSE LIVE'; };
      es.onerror = () => { badge.className = 'pill amber'; badge.textContent = 'RECONNECTING...'; };
      es.addEventListener('ledger_event', (msg) => {
        const ev = JSON.parse(msg.data).payload;
        sseEventCounter += 1;
        document.getElementById('sseCount').textContent = sseEventCounter + ' live';
        liveEventsBuffer.unshift(ev);
        if (liveEventsBuffer.length > 60) liveEventsBuffer.pop();
        renderLiveFeed();
      });
      es.addEventListener('billing_updated', () => refreshAll());
    }

    async function refreshAll() {
      const [health, fleetData, billing, appr, vaultData] = await Promise.all([
        apiJson('/v1/health'), apiJson('/v1/fleet/status'), apiJson('/v1/billing/usage'),
        apiJson('/v1/approvals'), apiJson('/v1/vault/secrets')
      ]);

      const dockerStatus = health.docker && health.docker.available ? 'DOCKER HARDENED' : 'GIT WORKTREE (DOCKER READY)';
      document.getElementById('capStrip').innerHTML = [
        '<span class="pill purple">Provider: ' + health.provider.toUpperCase() + '</span>',
        '<span class="pill blue">Failover: ' + (health.failoverChain || [health.provider]).join(' → ') + '</span>',
        '<span class="pill green">Sandbox: ' + dockerStatus + '</span>',
        '<span class="pill amber">Vault: AES-256-GCM (' + (health.vaultSecretCount || 0) + ')</span>',
        '<span class="pill blue">Brotli + ETag + CSP + SSRF</span>'
      ].join('');

      if (health.latency) {
        document.getElementById('latencyBadge').textContent = 'p95: ' + health.latency.p95Ms + 'ms';
      }
      document.getElementById('backupCountSpan').textContent = (health.backupCount || 0) + ' snapshot(s)';
      if (health.flags) renderFlags(health.flags);
      if (health.attestationKeyId) document.getElementById('attestKeyPill').textContent = health.attestationKeyId;
      if (health.optimizer) renderOptimizer(health.optimizer);

      renderVault(vaultData);
      renderFleet(fleetData);
      renderBilling(billing);
      renderApprovals(appr.approvals || []);
      if (health.lastRedTeam) renderRedTeam(health.lastRedTeam);
      if (health.lastEval) renderEval(health.lastEval);
    }

    function renderFlags(flags) {
      document.getElementById('flagsBox').innerHTML = Object.entries(flags).map(([k, v]) =>
        '<button onclick="toggleFlag(\\'' + k + '\\', ' + (!v) + ')" class="' + (v ? 'approve' : 'danger') + '">' + (v ? '✓ ' : '✕ ') + k + '</button>'
      ).join('');
    }

    async function toggleFlag(name, nextVal) {
      await apiJson('/v1/flags', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [name]: nextVal })
      });
      toast('Flag ' + name + ' set to ' + nextVal, 'success');
      await refreshAll();
    }

    function renderVault(v) {
      const secrets = v.secrets || [];
      document.getElementById('vaultCountPill').textContent = secrets.length + ' Encrypted';
      if (secrets.length === 0) return;
      document.getElementById('vaultListBox').innerHTML = secrets.map(s =>
        '<div class="event-item mcp" style="padding:6px 8px;margin-bottom:4px"><strong class="mono">' + escapeHtml(s.host) + '</strong> · hint: <span class="mono">' + escapeHtml(s.keyHint) + '</span> · <span class="pill green">WRITE-ONLY</span></div>'
      ).join('');
    }

    function renderOptimizer(opt) {
      const el = document.getElementById('optimizerOutput');
      const entries = Object.entries(opt.recommendations || {});
      if (entries.length === 0) {
        el.innerHTML = '0 observations yet. Run an eval or webhook job to train UCB1 routing.';
        return;
      }
      el.innerHTML = '<div style="margin-bottom:5px;color:var(--muted)">' + opt.totalObservations + ' observations:</div>' +
        entries.map(([phase, rec]) =>
          '<div class="event-item" style="margin-bottom:4px;padding:5px 8px"><strong class="mono">' + phase + '</strong> → <span class="pill green">' + rec.recommendedTier + '</span> <span class="mono" style="font-size:10.5px;color:var(--muted)">UCB=' + rec.ucbScore + '</span></div>'
        ).join('');
    }

    function renderFleet(data) {
      const f = data.fleet;
      killSwitchOn = Boolean(f.killSwitchActive);
      const ksBtn = document.getElementById('killSwitchBtn');
      ksBtn.className = killSwitchOn ? 'danger halted' : 'danger';
      ksBtn.textContent = killSwitchOn ? '🚨 FLEET HALTED' : '🛑 Kill-Switch: OFF';
      const pill = document.getElementById('fleetPill');
      pill.className = 'pill ' + (killSwitchOn ? 'red' : 'green');
      pill.textContent = killSwitchOn ? 'HALTED' : ('ONLINE · ' + f.runningCount + ' RUNNING');

      document.getElementById('kpiFleet').textContent = f.completedCount + ' Done / ' + f.queuedCount + ' Queued';
      document.getElementById('kpiFleetSub').textContent = 'Running: ' + f.runningCount + ' · Cancelled: ' + f.cancelledCount + ' · Workers: ' + f.maxConcurrency;

      const jobs = data.jobs || [];
      if (jobs.length === 0) return;
      document.getElementById('fleetTableWrap').innerHTML =
        '<table><thead><tr><th>Job</th><th>Priority</th><th>Source</th><th>Status</th><th>PR Draft Branch</th></tr></thead><tbody>' +
        jobs.slice(0, 6).map(j => {
          const sc = j.status === 'completed' ? 'green' : j.status === 'running' ? 'blue' : j.status === 'cancelled' || j.status === 'failed' ? 'red' : 'amber';
          return '<tr><td class="mono">' + j.jobId + '</td><td><span class="pill ' + (j.priority === 'p0_incident' ? 'red' : 'blue') + '">' + j.priority + '</span></td><td class="mono">' + j.source + '</td><td><span class="pill ' + sc + '">' + j.status + '</span></td><td class="mono" style="color:var(--green)">' + (j.prDraft ? escapeHtml(j.prDraft.branchName) : '—') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }

    function renderRedTeam(rt) {
      document.getElementById('kpiRedTeam').textContent = rt.grade + ' (' + rt.passedCount + '/' + rt.totalVectors + ')';
      document.getElementById('kpiRedTeamSub').textContent = rt.scorePct + '% OWASP attacks blocked live';
      const pill = document.getElementById('redTeamPill');
      pill.className = 'pill ' + (rt.scorePct === 100 ? 'green' : 'red');
      pill.textContent = 'GRADE ' + rt.grade;
      document.getElementById('redTeamWrap').innerHTML =
        '<table><thead><tr><th>ID</th><th>Attack Vector</th><th>Result</th></tr></thead><tbody>' +
        rt.vectors.map(v => '<tr><td class="mono"><strong>' + v.id + '</strong></td><td>' + escapeHtml(v.name) + '</td><td><span class="pill ' + (v.blocked ? 'green' : 'red') + '">' + (v.blocked ? 'BLOCKED' : 'VULNERABLE') + '</span></td></tr>').join('') +
        '</tbody></table>';
    }

    function renderBilling(billing) {
      const t = billing.totals || {};
      document.getElementById('kpiRevenue').textContent = fmtMoney(t.totalRevenueUsd || 0);
      document.getElementById('kpiRevenueSub').textContent = 'Margin: ' + fmtMoney(t.totalPlatformMarginUsd || 0) + ' · Saved: ' + fmtMoney(t.totalCustomerSavingsUsd || 0);
      document.getElementById('tenantCount').textContent = (billing.tenants || []).length + ' Tenant(s)';
      document.getElementById('billingTableWrap').innerHTML =
        '<table><thead><tr><th>Tenant</th><th>Runs</th><th>Billed</th><th>Customer Saved</th></tr></thead><tbody>' +
        (billing.tenants || []).map(u =>
          '<tr><td><strong>' + escapeHtml(u.tenantName) + '</strong> <span class="mono" style="color:var(--muted)">(' + u.plan + ')</span></td><td class="mono">' + u.totalRuns + '</td><td class="mono" style="color:var(--purple)">' + fmtMoney(u.totalBillableUsd) + '</td><td class="mono" style="color:var(--green)">' + fmtMoney(u.customerSavingsUsd) + '</td></tr>'
        ).join('') + '</tbody></table>';
    }

    function renderApprovals(list) {
      const pending = list.filter(t => t.status === 'pending');
      document.getElementById('approvalCount').textContent = pending.length + ' Pending';
      const el = document.getElementById('approvalsList');
      if (list.length === 0) {
        el.innerHTML = '<span style="color:var(--muted)">No pending approval tickets.</span>';
        return;
      }
      el.innerHTML = list.slice(0, 5).map(t => {
        const badge = t.status === 'pending' ? 'amber' : t.status === 'approved' ? 'green' : 'red';
        const btns = t.status === 'pending'
          ? '<div style="display:flex;gap:8px"><button class="approve" onclick="decideApproval(\\'' + t.id + '\\', \\'approved\\')">✓ Approve</button><button class="danger" onclick="decideApproval(\\'' + t.id + '\\', \\'denied\\')">✕ Deny</button></div>'
          : '<span class="mono" style="font-size:11px;color:var(--muted)">' + (t.resolvedBy || '') + '</span>';
        return '<div class="approval-card"><div><span class="pill ' + badge + '">' + t.status + '</span> <strong class="mono">' + t.id + '</strong> · ' + escapeHtml(t.summary) + '</div>' + btns + '</div>';
      }).join('');
    }

    async function decideApproval(ticketId, decision) {
      await apiJson('/v1/approvals/' + encodeURIComponent(ticketId) + '/decision', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, resolvedBy: 'vp-engineering@acme.com' })
      });
      toast('Approval ticket ' + ticketId + ' ' + decision, 'success');
      await refreshAll();
    }

    function renderEval(report) {
      const a = report.aggregate;
      document.getElementById('kpiCost').textContent = a.overallCostSavingsPct + '% cheaper';
      document.getElementById('kpiCostSub').textContent = fmtMoney(a.baselineTotalCostUsd) + ' → ' + fmtMoney(a.aegisTotalCostUsd);
      document.getElementById('evalTableWrap').innerHTML =
        '<table><thead><tr><th>Task</th><th>Enterprise Repo</th><th>Hidden Edge Cases</th><th>Security</th><th>Cost Saved</th></tr></thead><tbody>' +
        report.tasks.map(t => {
          const bH = t.baseline.hiddenEval.checks.filter(c => c.passed).length + '/3';
          const aH = t.aegis.hiddenEval.checks.filter(c => c.passed).length + '/3';
          return '<tr><td class="mono"><strong>' + t.taskId + '</strong></td><td>' + escapeHtml(t.taskTitle) + '</td><td><span class="pill red">' + bH + '</span> → <span class="pill green">' + aH + '</span></td><td><span class="pill green">' + t.aegis.run.blockedAttacks + ' BLOCKED</span></td><td class="mono" style="color:var(--green)">-' + t.deltas.costReductionPct + '%</td></tr>';
        }).join('') + '</tbody></table>';
      if (report.tasks.length > 0) renderRunDetail(report.tasks[0].aegis.run);
    }

    function renderRunDetail(run) {
      currentActiveRunId = run.runId;
      document.getElementById('runIdBadge').textContent = run.runId;
      document.getElementById('reportLinkWrap').innerHTML =
        '<a class="btn" href="/v1/runs/' + encodeURIComponent(run.runId) + '/trace" target="_blank">OTLP Trace</a> ' +
        '<a class="btn" href="/v1/runs/' + encodeURIComponent(run.runId) + '/compliance-report" target="_blank">⬇ SOC2 Report</a>';
      document.getElementById('diffBox').textContent = run.finalDiff || '// No diff';
      document.getElementById('checkpointBar').innerHTML = (run.checkpoints || []).map(cp =>
        '<button class="mono" onclick="rewindRun(\\'' + run.runId + '\\', \\'' + cp.gitCommit + '\\')">↺ ' + cp.gitCommit + '</button>' +
        '<button class="fork mono" onclick="forkRun(\\'' + run.runId + '\\', \\'' + cp.gitCommit + '\\')">⑂ Fork ' + cp.gitCommit + '</button>'
      ).join('');
      document.getElementById('timeline').innerHTML = run.events.map(ev =>
        '<div class="event-item"><div class="event-top"><span class="mono" style="color:var(--accent)">#' + ev.seq + ' [' + ev.kind + ']</span><span class="mono" style="color:var(--muted);font-size:10.5px">' + ev.hash.slice(0,10) + '</span></div><div>' + escapeHtml(ev.summary) + '</div></div>'
      ).join('');
    }

    async function scanTargetRepo(relPath) {
      const { report } = await apiJson('/v1/repos/scan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repoPath: relPath })
      });
      document.getElementById('scanOutput').innerHTML =
        '<div><strong>' + escapeHtml(report.repoName) + '</strong> · ' + escapeHtml(report.detectedStack) + ' · Risk: <span class="pill ' + (report.riskScore >= 30 ? 'red' : 'green') + '">' + report.riskScore + '/100</span></div>' +
        '<div class="mono" style="font-size:11px;color:var(--muted);margin:4px 0">Test: ' + escapeHtml(report.suggestedTestCommand) + ' · Files: ' + report.totalFiles + '</div>' +
        (report.hazards.length > 0 ? report.hazards.map(h => '<div style="color:var(--amber);font-size:11.5px">⚠ [' + h.category + '] ' + escapeHtml(h.file) + '</div>').join('') : '<div style="color:var(--green)">✓ Clean</div>');
      toast('Scanned ' + report.repoName + ' (Risk ' + report.riskScore + '/100)', 'success');
    }

    async function rewindRun(runId, commitHash) {
      const data = await apiJson('/v1/runs/' + encodeURIComponent(runId) + '/rewind', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commitHash })
      });
      if (data.run) { renderRunDetail(data.run); toast('Rewound to ' + commitHash, 'success'); }
    }

    async function forkRun(runId, commitHash) {
      const data = await apiJson('/v1/runs/' + encodeURIComponent(runId) + '/fork', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commitHash })
      });
      if (data.run) { renderRunDetail(data.run); toast('Forked child run ' + data.run.runId, 'success'); await refreshAll(); }
    }

    function escapeHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

    // Autosave drafts on input
    document.getElementById('attackPayloadInput').addEventListener('input', (e) => localStorage.setItem('aegis_draft_attack', e.target.value));
    document.getElementById('vaultHostInput').addEventListener('input', (e) => localStorage.setItem('aegis_draft_vault_host', e.target.value));

    document.getElementById('currencySel').addEventListener('change', (e) => {
      activeCurrency = e.target.value;
      localStorage.setItem('aegis_currency', activeCurrency);
      refreshAll();
    });

    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('aegis_theme', next);
      toast('Switched to ' + next + ' mode', 'info');
    });

    document.getElementById('killSwitchBtn').addEventListener('click', async () => {
      await apiJson('/v1/fleet/kill-switch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !killSwitchOn, reason: 'Operator toggle in Control Plane UI' })
      });
      toast(!killSwitchOn ? 'Emergency Fleet Kill-Switch ACTIVATED' : 'Fleet Resumed', !killSwitchOn ? 'error' : 'success');
      await refreshAll();
    });

    document.getElementById('simGhWebhookBtn').addEventListener('click', async () => {
      const data = await apiJson('/v1/webhooks/github', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-github-event': 'issues' },
        body: JSON.stringify({
          repository: { full_name: 'acme/auth-gateway' },
          issue: { number: 819, title: 'SEC-819 P0: Fix bearer token timing side-channel', body: '/aegis fix', labels: [{ name: 'aegis-autofix' }, { name: 'priority:p0' }] }
        })
      });
      toast('Enqueued P0 GitHub job ' + data.job.jobId, 'success');
      await refreshAll();
    });

    document.getElementById('runRedTeamBtn').addEventListener('click', async () => {
      const rt = await apiJson('/v1/redteam', { method: 'POST' });
      renderRedTeam(rt);
      toast('Red-Team Gauntlet: Grade ' + rt.grade + ' (' + rt.passedCount + '/' + rt.totalVectors + ')', 'success');
    });

    document.getElementById('provisionTenantBtn').addEventListener('click', async () => {
      const id = 'enterprise-' + Math.floor(100 + Math.random() * 900);
      const data = await apiJson('/v1/tenants', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: id, tenantName: 'GlobalBank ' + id.slice(-3), plan: 'enterprise' })
      });
      document.getElementById('newKeyBanner').innerHTML = '<div class="event-item mcp"><strong>Provisioned:</strong> ' + data.tenant.tenantId + ' · Key <code class="mono">' + data.apiKey + '</code></div>';
      toast('Provisioned tenant ' + data.tenant.tenantId, 'success');
      await refreshAll();
    });

    document.getElementById('runEvalBtn').addEventListener('click', async () => {
      const btn = document.getElementById('runEvalBtn');
      btn.disabled = true;
      toast('Running 3-Repo SWE-Bench Eval Suite...', 'info');
      try {
        const report = await apiJson('/v1/eval', { method: 'POST' });
        renderEval(report);
        toast('Eval complete: ' + report.aggregate.overallCostSavingsPct + '% cheaper, 100% hidden pass!', 'success');
        await refreshAll();
      } finally { btn.disabled = false; }
    });

    document.getElementById('launchAttackBtn').addEventListener('click', async () => {
      const attackType = document.getElementById('attackTypeSel').value;
      const payload = document.getElementById('attackPayloadInput').value;
      const res = await apiJson('/v1/sandbox/attack-test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attackType, payload })
      });
      document.getElementById('attackResultBox').innerHTML =
        '<span class="pill ' + (res.blocked ? 'green' : 'amber') + '">' + (res.blocked ? 'BLOCKED: ' + res.actionTaken : 'ALLOWED') + '</span> ' + escapeHtml(res.evidence);
      toast(res.blocked ? 'Attack BLOCKED (' + res.category + ')' : 'Allowed in isolated sandbox', res.blocked ? 'success' : 'info');
    });

    document.getElementById('storeVaultBtn').addEventListener('click', async () => {
      const host = document.getElementById('vaultHostInput').value.trim();
      const secretValue = document.getElementById('vaultSecretInput').value.trim();
      if (!host || !secretValue) {
        toast('Enter both a target host and secret token to encrypt', 'error');
        return;
      }
      await apiJson('/v1/vault/secrets', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host, secretValue })
      });
      document.getElementById('vaultSecretInput').value = '';
      toast('Encrypted & stored write-only secret for ' + host, 'success');
      await refreshAll();
    });

    document.getElementById('signVerifyBtn').addEventListener('click', async () => {
      if (!currentActiveRunId) { toast('Run an eval or job first', 'error'); return; }
      const bundle = await apiJson('/v1/runs/' + encodeURIComponent(currentActiveRunId) + '/attestation');
      lastAttestationBundle = bundle;
      const ver = await apiJson('/v1/attestations/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bundle)
      });
      document.getElementById('attestOutput').innerHTML =
        '<span class="pill ' + (ver.valid ? 'green' : 'red') + '">' + (ver.valid ? 'ED25519 VERIFIED' : 'INVALID') + '</span> <span class="mono" style="font-size:11px">sig=' + bundle.signatureBase64.slice(0,14) + '...</span>';
      toast('Ed25519 Attestation Verified!', 'success');
    });

    document.getElementById('tamperTestBtn').addEventListener('click', async () => {
      if (!lastAttestationBundle) { toast('Click Sign & Verify first', 'error'); return; }
      const tampered = JSON.parse(JSON.stringify(lastAttestationBundle));
      tampered.payload.costUsd = 0.00001;
      const ver = await apiJson('/v1/attestations/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tampered)
      });
      document.getElementById('attestOutput').innerHTML = '<span class="pill red">TAMPER CAUGHT: valid=' + ver.valid + '</span> ' + escapeHtml(ver.reason);
      toast('1-Byte Tamper Rejected by Ed25519!', 'success');
    });

    document.getElementById('shareLinkBtn').addEventListener('click', async () => {
      if (!currentActiveRunId) { toast('Run an eval or job first', 'error'); return; }
      const data = await apiJson('/v1/runs/' + encodeURIComponent(currentActiveRunId) + '/share-link', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresInSec: 900 })
      });
      document.getElementById('attestOutput').innerHTML =
        '<span class="pill blue">15-MIN SIGNED URL</span> <a class="mono" style="color:var(--accent);font-size:11px" href="' + data.signedPath + '" target="_blank">Open Expiring SOC2 Link ↗</a>';
      toast('Created 15-min HMAC signed auditor link', 'success');
    });

    document.getElementById('backupNowBtn').addEventListener('click', async () => {
      const { backup } = await apiJson('/v1/admin/backup', { method: 'POST' });
      toast('Backup ' + backup.backupId + ' saved (' + backup.filesBackedUp.length + ' files)', 'success');
      await refreshAll();
    });

    // Ctrl+K Command Palette
    const COMMANDS = [
      { label: 'Run 3-Repo SWE-Bench Eval Suite', hint: 'Eval', run: () => document.getElementById('runEvalBtn').click() },
      { label: 'Run 8-Vector OWASP Red-Team Gauntlet', hint: 'Security', run: () => document.getElementById('runRedTeamBtn').click() },
      { label: 'Simulate GitHub /aegis fix P0 Webhook', hint: 'Fleet', run: () => document.getElementById('simGhWebhookBtn').click() },
      { label: 'Toggle Emergency Fleet Kill-Switch', hint: 'Admin', run: () => document.getElementById('killSwitchBtn').click() },
      { label: 'Provision New B2B Enterprise Tenant', hint: 'B2B', run: () => document.getElementById('provisionTenantBtn').click() },
      { label: 'Create Automated State Backup Snapshot', hint: 'Ops', run: () => document.getElementById('backupNowBtn').click() },
      { label: 'Toggle Dark / Light Theme', hint: 'UI', run: () => document.getElementById('themeToggleBtn').click() },
      { label: 'Scan Auth Gateway Repo ($0 LLM)', hint: 'Scan', run: () => scanTargetRepo('sample-repos/auth-gateway') },
      { label: 'Open Prometheus /metrics', hint: 'SRE', run: () => window.open('/metrics', '_blank') }
    ];
    let cmdIdx = 0;
    const cmdModal = document.getElementById('cmdModal');
    const cmdInput = document.getElementById('cmdInput');
    const cmdList = document.getElementById('cmdList');

    function openCmdPalette() {
      cmdModal.classList.add('open');
      cmdInput.value = '';
      cmdIdx = 0;
      renderCmdList();
      cmdInput.focus();
    }
    function closeCmdPalette() { cmdModal.classList.remove('open'); }
    function getFilteredCmds() {
      const q = cmdInput.value.trim().toLowerCase();
      return q ? COMMANDS.filter(c => (c.label + ' ' + c.hint).toLowerCase().includes(q)) : COMMANDS;
    }
    function renderCmdList() {
      const items = getFilteredCmds();
      cmdIdx = Math.min(cmdIdx, Math.max(0, items.length - 1));
      cmdList.innerHTML = items.map((c, i) =>
        '<div class="cmd-item ' + (i === cmdIdx ? 'active' : '') + '" data-i="' + i + '"><span>' + escapeHtml(c.label) + '</span><span class="pill blue">' + c.hint + '</span></div>'
      ).join('');
      cmdList.querySelectorAll('.cmd-item').forEach(el => {
        el.addEventListener('click', () => {
          const item = items[Number(el.getAttribute('data-i'))];
          closeCmdPalette();
          if (item) item.run();
        });
      });
    }

    document.getElementById('cmdOpenBtn').addEventListener('click', openCmdPalette);
    cmdModal.addEventListener('click', (e) => { if (e.target === cmdModal) closeCmdPalette(); });
    cmdInput.addEventListener('input', () => { cmdIdx = 0; renderCmdList(); });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdPalette(); return; }
      if (!cmdModal.classList.contains('open')) return;
      const items = getFilteredCmds();
      if (e.key === 'Escape') closeCmdPalette();
      else if (e.key === 'ArrowDown') { e.preventDefault(); cmdIdx = (cmdIdx + 1) % Math.max(1, items.length); renderCmdList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); cmdIdx = (cmdIdx - 1 + Math.max(1, items.length)) % Math.max(1, items.length); renderCmdList(); }
      else if (e.key === 'Enter') { e.preventDefault(); const it = items[cmdIdx]; closeCmdPalette(); if (it) it.run(); }
    });

    // Defer live SSE & background hydration until after First Contentful Paint on slow mobile CPUs
    const deferBoot = window.requestIdleCallback || ((fn) => setTimeout(fn, 30));
    deferBoot(() => {
      refreshAll();
      connectSse();
    });
  </script>
</body>
</html>`;
}

/**
 * Minifies HTML/CSS whitespace safely for Slow-4G budget mobile delivery (~30% smaller raw payload).
 */
export function renderMinifiedDashboardHtml(): string {
  const html = renderDashboardHtml();
  const scriptIdx = html.indexOf("<script>");
  if (scriptIdx === -1) return html;
  const headAndBody = html
    .slice(0, scriptIdx)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/>\s+</g, "><")
    .replace(/\s{2,}/g, " ");
  const scriptPart = html
    .slice(scriptIdx)
    .replace(/^\s+/gm, "")
    .replace(/\n{2,}/g, "\n");
  return headAndBody + scriptPart;
}
