/**
 * Aegis v7 — True Google Gemini-Inspired Pure-Black Interface
 * - Deep OLED #000000 canvas with crisp rising golden-yellow light shafts & fine stardust embers from below
 * - Dead-center Gemini hero greeting, sculpted rounded-28px prompt capsule, and balanced single-row chips
 * - Live token-by-token SSE streaming from local Qwen2.5-3B-Instruct neural LLM ($0, zero API key)
 * - Slim collapsible 68px Gemini left rail holding Harness Ops, Security Lab, and Knowledge Studio
 */
export function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="description" content="Aegis AI & Enterprise Agent Harness: Local neural assistant with live streaming, zero-trust sandbox execution, dynamic routing, and Ed25519 attestations." />
  <meta name="theme-color" content="#000000" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23000000'/%3E%3Cpath d='M16 4l2.7 9.3L28 16l-9.3 2.7L16 28l-2.7-9.3L4 16l9.3-2.7L16 4z' fill='%23facc15'/%3E%3C/svg%3E" />
  <title>Aegis</title>
  <style>
    :root {
      --bg: #000000;
      --rail: rgba(7, 7, 9, 0.92);
      --capsule: rgba(20, 20, 24, 0.92);
      --capsule-focus: rgba(25, 25, 30, 0.96);
      --surface: rgba(14, 14, 18, 0.92);
      --surface-2: rgba(23, 23, 29, 0.94);
      --border: rgba(255, 255, 255, 0.085);
      --border-gold: rgba(250, 204, 21, 0.36);
      --text: #f5f5f7;
      --text-soft: #d4d4dc;
      --muted: #9898a6;
      --gold: #facc15;
      --gold-soft: #fef08a;
      --gold-dim: rgba(250, 204, 21, 0.12);
      --green: #4ade80;
      --red: #f87171;
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; padding: 0; background: var(--bg); color: var(--text); }
    body {
      font-family: "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      overflow: hidden;
      -webkit-font-smoothing: antialiased;
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
    }

    /* Crisp bottom-edge golden horizon glow (keeps upper 75% pure pitch #000000 black!) */
    .bottom-glow {
      position: fixed; left: 50%; bottom: -16vh; transform: translateX(-50%);
      width: 115vw; height: 34vh; pointer-events: none; z-index: 0;
      background:
        radial-gradient(ellipse 52% 62% at 50% 100%, rgba(250, 204, 21, 0.34) 0%, rgba(234, 179, 8, 0.14) 36%, rgba(161, 98, 7, 0.03) 65%, transparent 82%);
    }
    #raysCanvas {
      position: fixed; inset: 0; width: 100%; height: 100%;
      pointer-events: none; z-index: 0;
    }

    /* Gemini App Shell */
    .shell { position: relative; z-index: 1; display: flex; height: 100vh; width: 100vw; overflow: hidden; }

    /* Slim 68px Collapsible Gemini Left Rail */
    aside.rail {
      width: 68px; flex-shrink: 0; height: 100vh;
      background: var(--rail); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; align-items: center;
      padding: 14px 10px; gap: 10px;
      transition: width 0.22s cubic-bezier(0.2, 0, 0, 1);
      overflow: hidden; z-index: 25;
    }
    aside.rail.expanded { width: 264px; align-items: stretch; padding: 14px; }
    .rail-top { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 40px; }
    aside.rail.expanded .rail-top { justify-content: flex-start; }

    .icon-btn {
      width: 40px; height: 40px; border-radius: 50%; border: none;
      background: transparent; color: var(--text-soft); cursor: pointer;
      display: grid; place-items: center; flex-shrink: 0;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .icon-btn:hover { background: rgba(255, 255, 255, 0.08); color: var(--text); }

    .new-pill {
      height: 40px; width: 40px; border-radius: 999px;
      border: 1px solid var(--border); background: rgba(255, 255, 255, 0.04);
      color: var(--text-soft); display: flex; align-items: center; justify-content: center; gap: 10px;
      padding: 0; cursor: pointer; font-size: 13.5px; font-weight: 500;
      white-space: nowrap; overflow: hidden;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, width 0.2s ease;
    }
    aside.rail.expanded .new-pill { width: 100%; justify-content: flex-start; padding: 0 14px; }
    .new-pill:hover { background: var(--gold-dim); border-color: var(--border-gold); color: var(--gold-soft); }
    .rail-label { display: none; }
    aside.rail.expanded .rail-label { display: inline; }

    .rail-nav { display: flex; flex-direction: column; gap: 4px; width: 100%; margin-top: 6px; }
    .rail-item {
      height: 40px; width: 40px; margin: 0 auto; border-radius: 999px;
      border: 1px solid transparent; background: transparent; color: var(--muted);
      cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 12px;
      padding: 0; font-size: 13.5px; font-weight: 500; white-space: nowrap; overflow: hidden;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    aside.rail.expanded .rail-item { width: 100%; justify-content: flex-start; padding: 0 14px; margin: 0; }
    .rail-item:hover { background: rgba(255, 255, 255, 0.06); color: var(--text); }
    .rail-item.active { background: var(--gold-dim); color: var(--gold-soft); border-color: rgba(250, 204, 21, 0.24); }
    .rail-item svg { width: 18px; height: 18px; flex-shrink: 0; }

    .recent-section {
      display: none; flex: 1; min-height: 0; flex-direction: column; gap: 4px;
      margin-top: 12px; overflow-y: auto; border-top: 1px solid var(--border); padding-top: 12px;
    }
    aside.rail.expanded .recent-section { display: flex; }
    .recent-heading { font-size: 11px; font-weight: 600; color: var(--muted); padding: 0 10px 4px; }
    .recent-btn {
      width: 100%; text-align: left; padding: 8px 12px; border-radius: 999px;
      background: transparent; border: none; color: var(--text-soft); font-size: 12.5px;
      cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .recent-btn:hover { background: rgba(255, 255, 255, 0.06); color: var(--text); }

    .rail-bottom {
      margin-top: auto; width: 100%; display: flex; flex-direction: column; gap: 6px;
      align-items: center; padding-top: 8px; border-top: 1px solid var(--border);
    }
    aside.rail.expanded .rail-bottom { align-items: stretch; }
    .rail-meta {
      display: none; font-size: 11px; color: var(--muted);
      justify-content: space-between; align-items: center; padding: 2px 8px;
    }
    aside.rail.expanded .rail-meta { display: flex; }

    /* Main Stage */
    main.stage { flex: 1; display: flex; flex-direction: column; min-width: 0; height: 100vh; position: relative; }

    /* Minimal Gemini Top Bar */
    header.topbar {
      height: 58px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 24px; background: transparent;
    }
    .top-left { display: flex; align-items: center; gap: 10px; }
    .mobile-menu-btn { display: none; }
    .wordmark {
      font-size: 19px; font-weight: 500; letter-spacing: -0.02em; color: var(--text);
      display: inline-flex; align-items: center; gap: 9px;
    }
    .model-badge {
      font-size: 11.5px; font-weight: 500; color: var(--gold);
      padding: 3px 10px; border-radius: 999px;
      background: rgba(250, 204, 21, 0.09); border: 1px solid rgba(250, 204, 21, 0.24);
      display: inline-flex; align-items: center; gap: 6px;
    }
    .model-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--gold); box-shadow: 0 0 8px var(--gold); }
    .top-right { display: flex; align-items: center; gap: 10px; }
    .avatar-circle {
      width: 34px; height: 34px; border-radius: 50%;
      background: #141418; border: 1px solid var(--border-gold); color: var(--gold);
      display: grid; place-items: center; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .subtle-btn {
      height: 34px; padding: 0 13px; border-radius: 999px;
      background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border);
      color: var(--text-soft); font-size: 12.5px; font-weight: 500; cursor: pointer;
      display: inline-flex; align-items: center; gap: 6px; text-decoration: none;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .subtle-btn:hover { background: rgba(255, 255, 255, 0.09); border-color: var(--border-gold); color: var(--text); }
    .subtle-btn.gold { background: var(--gold); color: #000; border-color: var(--gold); font-weight: 600; }
    .subtle-btn.gold:hover { background: var(--gold-soft); color: #000; }
    .subtle-btn.danger { color: var(--red); border-color: rgba(248, 113, 113, 0.3); }
    .subtle-btn.danger.halted { background: #dc2626; color: #fff; border-color: #ef4444; }

    /* Views */
    .view { display: none; flex: 1; min-height: 0; overflow-y: auto; }
    .view.active { display: flex; flex-direction: column; }

    /* === GEMINI HERO & STREAMING CHAT === */
    #view-chat { position: relative; }
    .chat-scroll {
      flex: 1; overflow-y: auto; padding: 12px 24px 168px;
      display: flex; flex-direction: column; align-items: center;
    }
    .hero-wrap {
      margin: auto; width: 100%; max-width: 760px;
      display: flex; flex-direction: column; align-items: center; text-align: center;
      padding: 0 8px 6vh; gap: 28px;
    }
    .hero-greeting { display: flex; flex-direction: column; align-items: center; gap: 8px; }
    .hero-hi {
      display: inline-flex; align-items: center; gap: 9px;
      font-size: 18px; font-weight: 500; color: var(--text-soft); letter-spacing: -0.01em;
    }
    .spark-icon {
      width: 22px; height: 22px; flex-shrink: 0;
      filter: drop-shadow(0 0 12px rgba(250, 204, 21, 0.85));
    }
    .hero-title {
      margin: 0; font-size: clamp(32px, 4.4vw, 46px); font-weight: 500;
      letter-spacing: -0.03em; line-height: 1.15;
      background: linear-gradient(92deg, #ffffff 10%, #fef9c3 62%, #facc15 100%);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent;
    }

    /* Sculpted Gemini Prompt Capsule */
    .capsule-dock {
      width: 100%; max-width: 740px;
      display: flex; flex-direction: column; align-items: center; gap: 16px;
    }
    .capsule-dock.docked {
      position: absolute; left: 50%; transform: translateX(-50%); bottom: 20px;
      width: calc(100% - 40px); max-width: 740px; z-index: 15;
    }
    .prompt-capsule {
      position: relative;
      width: 100%; border-radius: 28px;
      background: var(--capsule);
      border: 1px solid rgba(255, 255, 255, 0.11);
      padding: 15px 16px 12px 22px;
      box-shadow: 0 20px 56px rgba(0, 0, 0, 0.78), 0 1px 0 rgba(250, 204, 21, 0.18) inset;
      transition: border-color 0.18s ease, box-shadow 0.18s ease, background 0.18s ease;
      text-align: left;
    }
    .tools-popover {
      display: none; position: absolute; left: 0; top: calc(100% + 10px);
      width: min(370px, 88vw); max-height: 360px; overflow-y: auto;
      background: #0c0c10; border: 1px solid var(--border-gold);
      border-radius: 18px; padding: 10px; z-index: 40;
      box-shadow: 0 22px 60px rgba(0, 0, 0, 0.92), 0 0 28px rgba(250, 204, 21, 0.12);
    }
    .capsule-dock.docked .tools-popover { top: auto; bottom: calc(100% + 10px); }
    .tools-popover.open { display: block; }
    .tools-pop-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 4px 8px 8px; border-bottom: 1px solid var(--border); margin-bottom: 6px;
      font-size: 11.5px; font-weight: 600; color: var(--gold-soft);
    }
    .tool-row-btn {
      width: 100%; text-align: left; padding: 8px 10px; border-radius: 11px; border: none;
      background: transparent; color: var(--text-soft); cursor: pointer;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      font-size: 12.5px; transition: background 0.14s ease, color 0.14s ease;
    }
    .tool-row-btn:hover { background: var(--gold-dim); color: var(--gold-soft); }
    .tool-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--green); flex-shrink: 0; }
    .tool-dot.open { background: var(--red); }
    .tool-dot.half_open { background: var(--gold); }
    .prompt-capsule:focus-within {
      background: var(--capsule-focus);
      border-color: var(--border-gold);
      box-shadow: 0 22px 60px rgba(0, 0, 0, 0.85), 0 0 36px rgba(250, 204, 21, 0.16);
    }
    .prompt-capsule input {
      width: 100%; background: transparent; border: none; color: var(--text);
      font-size: 16px; line-height: 1.5; padding: 2px 2px 13px; outline: none;
    }
    .prompt-capsule input::placeholder { color: var(--muted); }
    .prompt-capsule input:focus-visible { outline: none; }

    .capsule-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .capsule-left, .capsule-right { display: flex; align-items: center; gap: 6px; }
    .cap-tool-btn {
      height: 34px; padding: 0 12px; border-radius: 999px; border: none;
      background: transparent; color: var(--muted); font-size: 12.5px; font-weight: 500;
      display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .cap-tool-btn:hover { background: rgba(255, 255, 255, 0.08); color: var(--text); }
    .cap-model-tag {
      font-size: 12px; color: var(--muted); padding: 4px 10px; border-radius: 999px;
      background: rgba(255, 255, 255, 0.045);
    }
    .cap-send {
      width: 38px; height: 38px; border-radius: 50%; border: none;
      background: var(--gold); color: #000; cursor: pointer;
      display: grid; place-items: center;
      transition: transform 0.14s ease, background 0.14s ease;
    }
    .cap-send:hover { background: var(--gold-soft); transform: scale(1.04); }
    .cap-send:disabled { opacity: 0.45; cursor: not-allowed; transform: none; }

    /* Single Balanced Row of Gemini Suggestion Chips */
    .chip-row {
      display: flex; justify-content: center; flex-wrap: nowrap; gap: 9px; width: 100%;
    }
    .suggest-chip {
      height: 36px; padding: 0 15px; border-radius: 999px;
      background: rgba(18, 18, 22, 0.82); border: 1px solid var(--border);
      color: var(--text-soft); font-size: 13px; font-weight: 500; cursor: pointer;
      display: inline-flex; align-items: center; gap: 7px; white-space: nowrap;
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
    }
    .suggest-chip:hover {
      background: rgba(250, 204, 21, 0.11); border-color: var(--border-gold);
      color: var(--gold-soft); transform: translateY(-1px);
    }
    .suggest-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--gold); }

    /* Clean Gemini Conversation Thread */
    .thread-col {
      width: 100%; max-width: 740px; display: none; flex-direction: column; gap: 28px; padding-top: 16px;
    }
    .turn-user { display: flex; justify-content: flex-end; }
    .turn-user-bubble {
      max-width: 76%; padding: 12px 18px; border-radius: 22px 22px 6px 22px;
      background: rgba(28, 28, 35, 0.94); border: 1px solid rgba(255, 255, 255, 0.08);
      color: var(--text); font-size: 15px; line-height: 1.55;
    }
    .turn-ai { display: flex; align-items: flex-start; gap: 14px; animation: fadeUp 0.2s ease-out; }
    @keyframes fadeUp { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
    .ai-star-wrap { width: 28px; height: 28px; flex-shrink: 0; margin-top: 2px; display: grid; place-items: center; }
    .ai-body { flex: 1; min-width: 0; font-size: 15px; line-height: 1.72; color: var(--text); }
    .ai-body p { margin: 0 0 12px; }
    .ai-body p:last-child { margin-bottom: 0; }
    .ai-body ul, .ai-body ol { margin: 6px 0 12px; padding-left: 22px; }
    .ai-body li { margin-bottom: 6px; }
    .ai-body h3, .ai-body h4 { margin: 14px 0 6px; color: var(--gold-soft); font-weight: 600; font-size: 15.5px; }
    .ai-body code.inline {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: rgba(250, 204, 21, 0.12); color: var(--gold-soft);
      padding: 2px 6px; border-radius: 6px; font-size: 13px;
    }
    .code-wrap {
      margin: 12px 0; border-radius: 14px; overflow: hidden;
      background: #0b0b0f; border: 1px solid var(--border);
    }
    .code-head {
      display: flex; justify-content: space-between; align-items: center;
      padding: 7px 14px; background: rgba(255, 255, 255, 0.03);
      border-bottom: 1px solid var(--border); font-size: 11.5px; color: var(--muted);
    }
    .code-copy {
      background: transparent; border: none; color: var(--text-soft); font-size: 11.5px; cursor: pointer;
    }
    .code-copy:hover { color: var(--gold); }
    .code-wrap pre {
      margin: 0; padding: 14px; overflow-x: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 13px; line-height: 1.55; color: #e4e4ec;
    }
    .stream-cursor {
      display: inline-block; width: 7px; height: 15px; background: var(--gold);
      vertical-align: -2px; margin-left: 3px; border-radius: 2px;
      animation: blink 0.9s steps(2) infinite;
    }
    @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.15; } }
    .ai-actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
    .tool-strip { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .tool-pill {
      display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px;
      background: rgba(250, 204, 21, 0.08); border: 1px solid rgba(250, 204, 21, 0.26);
      color: var(--gold-soft); font-size: 11px; font-weight: 500;
    }
    .tool-pill span.dim { color: var(--muted); font-weight: 400; }
    .copy-btn {
      height: 28px; padding: 0 10px; border-radius: 999px; border: 1px solid transparent;
      background: transparent; color: var(--muted); font-size: 11.5px; cursor: pointer;
    }
    .copy-btn:hover { background: rgba(255, 255, 255, 0.06); color: var(--text); border-color: var(--border); }

    /* === SECONDARY WORKSPACE VIEWS === */
    .console-wrap { width: 100%; max-width: 1080px; margin: 0 auto; padding: 16px 24px 72px; }
    .console-head { display: flex; justify-content: space-between; align-items: flex-end; flex-wrap: wrap; gap: 12px; margin-bottom: 22px; }
    .console-head h2 { margin: 0; font-size: 24px; font-weight: 500; letter-spacing: -0.025em; }
    .console-head p { margin: 4px 0 0; font-size: 13.5px; color: var(--muted); }
    .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 18px;
      padding: 18px; margin-bottom: 14px;
      content-visibility: auto; contain-intrinsic-size: auto 200px;
    }
    .grid-4 .card, .grid-2 .card { margin-bottom: 0; }
    .card h3 {
      margin: 0 0 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.07em;
      color: var(--muted); display: flex; justify-content: space-between; align-items: center; gap: 8px;
    }
    .kpi { font-size: 24px; font-weight: 600; color: var(--gold); letter-spacing: -0.03em; }
    .kpi-sub { font-size: 11.5px; color: var(--muted); margin-top: 4px; }
    .field {
      background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
      border-radius: 10px; padding: 9px 12px; font-size: 13px; font-family: inherit;
    }
    .field:focus { outline: none; border-color: var(--gold); }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .pill {
      display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px;
      font-size: 11px; font-weight: 600; border: 1px solid var(--border); color: var(--text-soft);
    }
    .pill.gold { border-color: var(--border-gold); background: var(--gold-dim); color: var(--gold-soft); }
    .pill.green { border-color: rgba(74, 222, 128, 0.32); background: rgba(74, 222, 128, 0.1); color: var(--green); }
    .pill.red { border-color: rgba(248, 113, 113, 0.32); background: rgba(248, 113, 113, 0.1); color: var(--red); }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; }
    pre.diff-pre {
      margin: 0; padding: 12px; border-radius: 12px; background: #050507; color: var(--text-soft);
      border: 1px solid var(--border); overflow-x: auto; font-size: 11.5px; line-height: 1.45; max-height: 260px;
    }
    .kb-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .kb-card {
      padding: 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border);
      cursor: pointer; transition: border-color 0.15s ease;
    }
    .kb-card:hover { border-color: var(--border-gold); }
    .kb-card strong { display: block; font-size: 13.5px; color: var(--text); margin-bottom: 4px; }
    .kb-card p { margin: 0; font-size: 12px; color: var(--muted); line-height: 1.45; }

    /* Toast & Command Palette */
    #toastStack { position: fixed; right: 20px; bottom: 20px; z-index: 90; display: flex; flex-direction: column; gap: 8px; max-width: 340px; }
    .toast {
      background: #111115; border: 1px solid var(--border-gold); border-left: 3px solid var(--gold);
      color: var(--text); padding: 10px 14px; border-radius: 12px; font-size: 12.5px;
    }
    .toast.error { border-left-color: var(--red); border-color: rgba(248, 113, 113, 0.4); }
    .toast.success { border-left-color: var(--green); }

    #cmdModal {
      display: none; position: fixed; inset: 0; z-index: 100;
      background: rgba(0, 0, 0, 0.84); align-items: flex-start; justify-content: center; padding-top: 14vh;
    }
    #cmdModal.open { display: flex; }
    .cmd-box {
      width: min(540px, 92vw); background: #0e0e12; border: 1px solid var(--border-gold);
      border-radius: 18px; overflow: hidden; box-shadow: 0 0 60px rgba(250, 204, 21, 0.14);
    }
    .cmd-box input {
      width: 100%; border: none; border-bottom: 1px solid var(--border);
      padding: 15px 18px; font-size: 14.5px; background: transparent; color: var(--text); outline: none;
    }
    .cmd-box input:focus-visible { outline: none; }
    .cmd-list { max-height: 300px; overflow-y: auto; }
    .cmd-item {
      padding: 11px 18px; cursor: pointer; display: flex; justify-content: space-between;
      font-size: 13px; color: var(--text-soft); border-bottom: 1px solid rgba(255, 255, 255, 0.04);
    }
    .cmd-item:hover, .cmd-item.active { background: var(--gold-dim); color: var(--gold-soft); }

    button:focus-visible, a:focus-visible, select:focus-visible, textarea:focus-visible {
      outline: 2px solid var(--gold); outline-offset: 2px;
    }

    @media (max-width: 860px) {
      .grid-4, .grid-2, .kb-grid { grid-template-columns: 1fr; }
      .chip-row { flex-wrap: wrap; }
      aside.rail {
        position: fixed; left: 0; top: 0; bottom: 0;
        transform: translateX(-100%); width: 264px; align-items: stretch; padding: 14px;
      }
      aside.rail.expanded { transform: translateX(0); }
      .mobile-menu-btn { display: grid; }
      button, select, input { min-height: 36px; }
    }
  </style>
</head>
<body>
  <div class="bottom-glow" aria-hidden="true"></div>
  <canvas id="raysCanvas" aria-hidden="true"></canvas>

  <div class="shell">
    <aside class="rail" id="rail">
      <div class="rail-top">
        <button id="railToggleBtn" class="icon-btn" type="button" aria-label="Toggle navigation menu" title="Menu">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        </button>
      </div>

      <button id="newChatBtn" class="new-pill" type="button" aria-label="New chat" title="New chat">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        <span class="rail-label">New chat</span>
      </button>

      <nav class="rail-nav" aria-label="Main navigation">
        <button class="rail-item active" type="button" data-view="chat" aria-label="Aegis Chat" title="Chat">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2L12 2z"/></svg>
          <span class="rail-label">Aegis Chat</span>
        </button>
        <button class="rail-item" type="button" data-view="fleet" aria-label="Harness Ops and Eval" title="Harness Ops & Eval">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
          <span class="rail-label">Harness Ops &amp; Eval</span>
        </button>
        <button class="rail-item" type="button" data-view="security" aria-label="Security Lab" title="Security Lab">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span class="rail-label">Security Lab</span>
        </button>
        <button class="rail-item" type="button" data-view="knowledge" aria-label="Knowledge Studio" title="Knowledge Studio">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
          <span class="rail-label">Knowledge Studio</span>
        </button>
      </nav>

      <div class="recent-section" id="recentWrap">
        <div class="recent-heading">Recent</div>
        <div id="chatHistoryList" style="display:flex;flex-direction:column;gap:2px;"></div>
      </div>

      <div class="rail-bottom">
        <div class="rail-meta">
          <span id="sseStatus">Live</span>
          <span id="latencyPill" class="mono">p95: — ms</span>
        </div>
        <button id="cmdOpenBtn" class="rail-item" type="button" aria-label="Command palette" title="Commands (Ctrl+K)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <span class="rail-label">Commands (Ctrl+K)</span>
        </button>
      </div>
    </aside>

    <main class="stage">
      <header class="topbar">
        <div class="top-left">
          <button id="mobileMenuBtn" class="icon-btn mobile-menu-btn" type="button" aria-label="Open menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
          </button>
          <span class="wordmark">
            Aegis
            <span class="model-badge" id="topModelBadge"><span class="model-dot"></span><span id="topModelText">Aegis 3B</span></span>
          </span>
        </div>
        <div class="top-right">
          <button id="avatarCmdBtn" class="avatar-circle" type="button" aria-label="Open workspace commands" title="Quick Actions (Ctrl+K)">A</button>
        </div>
      </header>

      <!-- VIEW 1: GEMINI HERO & STREAMING CHAT -->
      <section id="view-chat" class="view active" aria-label="Aegis Chat">
        <div class="chat-scroll" id="chatScroll">
          <div id="heroWrap" class="hero-wrap">
            <div class="hero-greeting">
              <div class="hero-hi">
                <svg class="spark-icon" viewBox="0 0 24 24" fill="#facc15" aria-hidden="true"><path d="M12 2l2.3 7.7L22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3L12 2z"/></svg>
                <span>Hello</span>
              </div>
              <h1 class="hero-title">What can I help you with?</h1>
            </div>

            <div id="capsuleDock" class="capsule-dock">
              <form id="chatForm" class="prompt-capsule">
                <div id="toolsPopover" class="tools-popover" role="dialog" aria-label="Live Harness Tools">
                  <div class="tools-pop-head">
                    <span>⚡ Live Harness Tools</span>
                    <button type="button" class="copy-btn" onclick="closeToolsPopover();switchView('knowledge')">+ Knowledge</button>
                  </div>
                  <div id="toolsPopoverList" style="display:flex;flex-direction:column;gap:2px;"></div>
                </div>
                <input id="chatInput" aria-label="Ask Aegis" type="text" placeholder="Ask Aegis anything..." autocomplete="off" />
                <div class="capsule-footer">
                  <div class="capsule-left">
                    <button id="toolsMenuBtn" type="button" class="cap-tool-btn" aria-label="Open live harness tools" title="Live Harness Tools">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                    </button>
                    <button type="button" class="cap-tool-btn" onclick="switchView('fleet')">Harness Ops</button>
                    <button type="button" class="cap-tool-btn" onclick="switchView('security')">Security Lab</button>
                  </div>
                  <div class="capsule-right">
                    <span class="cap-model-tag" id="capModelLabel">Aegis 3B</span>
                    <button id="chatSendBtn" class="cap-send" type="submit" aria-label="Send message">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>
                    </button>
                  </div>
                </div>
              </form>

              <div id="heroChips" class="chip-row">
                <button class="suggest-chip" type="button" onclick="askPreset('Write and run python to print first 8 fibonacci numbers')">
                  <span class="suggest-dot"></span>Run Python code
                </button>
                <button class="suggest-chip" type="button" onclick="askPreset('500 USD to INR')">
                  <span class="suggest-dot"></span>Live FX rate
                </button>
                <button class="suggest-chip" type="button" onclick="askPreset('Fix billing bug in sample-repo')">
                  <span class="suggest-dot"></span>Fix repo bug
                </button>
                <button class="suggest-chip" type="button" onclick="askPreset('Run red-team security gauntlet')">
                  <span class="suggest-dot"></span>Security audit
                </button>
              </div>
            </div>
          </div>

          <div id="chatMessages" class="thread-col"></div>
        </div>
      </section>

      <!-- VIEW 2: HARNESS OPS & EVAL -->
      <section id="view-fleet" class="view" aria-label="Harness Operations and Eval">
        <div class="console-wrap">
          <div class="console-head">
            <div>
              <h2>Harness Operations &amp; Eval</h2>
              <p>Autonomous fleet queue, 3-repo SWE-bench leaderboard, multi-tenant billing, and live telemetry.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <select id="currencySel" class="field" aria-label="Display currency" style="padding:6px 10px;font-size:12px;">
                <option value="USD">USD ($)</option>
                <option value="INR">INR (₹)</option>
                <option value="EUR">EUR (€)</option>
              </select>
              <button id="killSwitchBtn" class="subtle-btn danger" type="button">Kill-Switch: OFF</button>
              <button id="simGhWebhookBtn" class="subtle-btn" type="button">GitHub /aegis</button>
              <button id="provisionTenantBtn" class="subtle-btn" type="button">+ Tenant</button>
              <button id="backupNowBtn" class="subtle-btn" type="button">Backup</button>
              <button id="runEvalBtn" class="subtle-btn gold" type="button">Run 3-Repo Eval</button>
            </div>
          </div>

          <div class="grid-4">
            <div class="card"><h3>Cost Savings</h3><div class="kpi" id="kpiCost">—</div><div class="kpi-sub" id="kpiCostSub">Dynamic routing vs frontier</div></div>
            <div class="card"><h3>Security Grade</h3><div class="kpi" id="kpiRedTeam">—</div><div class="kpi-sub" id="kpiRedTeamSub">8 OWASP Agentic vectors</div></div>
            <div class="card"><h3>Fleet Queue</h3><div class="kpi" id="kpiFleet">0 Done</div><div class="kpi-sub" id="kpiFleetSub">Priority lanes active</div></div>
            <div class="card"><h3>B2B Revenue</h3><div class="kpi" id="kpiRevenue">—</div><div class="kpi-sub" id="kpiRevenueSub">Multi-tenant metering</div></div>
          </div>

          <div class="grid-2">
            <div class="card">
              <h3>Autonomous Fleet Queue <span id="fleetPill" class="pill green">ONLINE</span></h3>
              <div id="fleetTableWrap" style="font-size:12.5px;color:var(--muted);">No jobs yet. Trigger a GitHub webhook or enqueue via SDK.</div>
            </div>
            <div class="card">
              <h3>Maker-Checker Approval Queue <span id="approvalsPill" class="pill gold">0 Pending</span></h3>
              <div id="approvalsTableWrap" style="font-size:12.5px;color:var(--muted);">No pending human approvals. Runs touching protected files pause here for Maker-Checker sign-off.</div>
            </div>
          </div>

          <div class="card">
            <h3>B2B Tenant Billing <span id="tenantCount" class="pill gold">1 Tenant</span></h3>
            <div id="newKeyBanner" style="margin-bottom:8px;"></div>
            <div id="billingTableWrap" style="font-size:12.5px;color:var(--muted);">Loading...</div>
          </div>

          <div class="card">
            <h3>3-Repo SWE-Bench Eval Leaderboard</h3>
            <div id="evalTableWrap" style="font-size:12.5px;color:var(--muted);">Click <strong>Run 3-Repo Eval</strong> to benchmark Naive Frontier vs Aegis across 3 enterprise repositories.</div>
          </div>

          <div class="grid-2">
            <div class="card">
              <h3>Live Telemetry <input id="feedSearchInput" class="field" aria-label="Filter telemetry events" type="search" placeholder="Filter..." style="width:140px;padding:4px 8px;font-size:11px;" /></h3>
              <div id="liveFeed" style="max-height:220px;overflow-y:auto;font-size:12px;color:var(--muted);">Listening for live events...</div>
            </div>
            <div class="card">
              <h3>Verified Diff &amp; Feature Flags <span id="reportLinkWrap"></span></h3>
              <div id="flagsBox" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;"></div>
              <pre id="diffBox" class="diff-pre mono">// Run an eval or job to inspect the verified git diff...</pre>
            </div>
          </div>
        </div>
      </section>

      <!-- VIEW 3: SECURITY LAB -->
      <section id="view-security" class="view" aria-label="Security Lab">
        <div class="console-wrap">
          <div class="console-head">
            <div>
              <h2>Zero-Trust Security Lab</h2>
              <p>OWASP 8-Vector Red-Team Gauntlet, Judge Attack Sandbox, AES-256-GCM Write-Only Vault, and Ed25519 Attestations.</p>
            </div>
            <button id="runRedTeamBtn" class="subtle-btn gold" type="button">Run 8-Vector Red-Team</button>
          </div>

          <div class="grid-2">
            <div class="card">
              <h3>Interactive Attack Sandbox <span class="pill red">Firewall</span></h3>
              <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
                <select id="attackTypeSel" class="field" aria-label="Attack surface type">
                  <option value="shell">Shell Attack</option>
                  <option value="proxy">SSRF / Blind Proxy</option>
                  <option value="prompt_injection">Prompt Injection</option>
                  <option value="diff">Malicious Git Diff</option>
                </select>
                <input id="attackPayloadInput" class="field mono" aria-label="Attack payload" type="text" style="flex:1;min-width:180px;" value="http://169.254.169.254/latest/meta-data/" />
                <button id="launchAttackBtn" class="subtle-btn danger" type="button">Test</button>
              </div>
              <div id="attackResultBox" style="font-size:12.5px;color:var(--muted);">Test SSRF, secret exfiltration, prompt injection, or unsafe diffs against the live firewall.</div>
            </div>

            <div class="card">
              <h3>AES-256-GCM Write-Only Vault <span id="vaultCountPill" class="pill gold">0 Secrets</span></h3>
              <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
                <input id="vaultHostInput" class="field mono" aria-label="Target API hostname" type="text" style="flex:1;" value="api.github.com" />
                <input id="vaultSecretInput" class="field mono" aria-label="Credential secret value" type="password" style="flex:1;" placeholder="Enter token to encrypt..." />
                <button id="storeVaultBtn" class="subtle-btn gold" type="button">Encrypt</button>
              </div>
              <div id="vaultListBox" style="font-size:12px;color:var(--muted);">Encrypted secrets injected strictly outside the sandbox.</div>
            </div>
          </div>

          <div class="grid-2">
            <div class="card">
              <h3>Red-Team Gauntlet <span id="redTeamPill" class="pill gold">Ready</span></h3>
              <div id="redTeamWrap" style="font-size:12.5px;color:var(--muted);">Run the 8-vector gauntlet to verify every defense layer live.</div>
            </div>
            <div class="card">
              <h3>Ed25519 Attestation &amp; Repo Scanner <span id="attestKeyPill" class="pill gold">Ed25519</span></h3>
              <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:10px;">
                <button id="signVerifyBtn" class="subtle-btn" type="button">Sign &amp; Verify</button>
                <button id="tamperTestBtn" class="subtle-btn danger" type="button">1-Byte Tamper</button>
                <button id="merkleProofBtn" class="subtle-btn" type="button">Merkle O(log N)</button>
                <button id="causalDagBtn" class="subtle-btn" type="button">Causal DAG</button>
                <button id="shareLinkBtn" class="subtle-btn" type="button">Auditor URL</button>
                <button class="subtle-btn" type="button" onclick="scanTargetRepo('sample-repos/auth-gateway')">Scan Auth Repo</button>
                <button id="sbflBtn" class="subtle-btn" type="button">SBFL Fault Map</button>
              </div>
              <div id="attestOutput" style="font-size:12px;color:var(--muted);margin-bottom:8px;">Run an eval first to generate cryptographic attestations.</div>
              <div id="scanOutput" style="font-size:12px;color:var(--muted);"></div>
            </div>
          </div>
        </div>
      </section>

      <!-- VIEW 4: KNOWLEDGE STUDIO -->
      <section id="view-knowledge" class="view" aria-label="Knowledge Studio">
        <div class="console-wrap">
          <div class="console-head">
            <div>
              <h2>Knowledge Studio</h2>
              <p>Add custom company docs, coding rules, or domain facts that Aegis automatically weaves into its answers.</p>
            </div>
            <input id="kbSearchInput" class="field" aria-label="Search knowledge" type="search" placeholder="Search topics..." style="width:230px;" />
          </div>

          <div class="card" style="border-color: var(--border-gold);">
            <h3>Add New Knowledge</h3>
            <div class="grid-2" style="margin-bottom:10px;">
              <input id="teachTitle" class="field" aria-label="Topic title" type="text" placeholder="Topic title" />
              <input id="teachCategory" class="field" aria-label="Category" type="text" placeholder="Category (e.g. Architecture)" />
            </div>
            <input id="teachQuestion" class="field" aria-label="Question" type="text" style="width:100%;margin-bottom:10px;" placeholder="Question this answers..." />
            <textarea id="teachAnswer" class="field" aria-label="Answer" rows="3" style="width:100%;margin-bottom:10px;" placeholder="Detailed answer..."></textarea>
            <button id="saveTeachBtn" class="subtle-btn gold" type="button">Save Knowledge</button>
          </div>

          <div id="kbGrid" class="kb-grid"></div>
        </div>
      </section>
    </main>
  </div>

  <div id="toastStack" aria-live="polite"></div>

  <div id="cmdModal" role="dialog" aria-modal="true" aria-label="Command Palette">
    <div class="cmd-box">
      <input id="cmdInput" aria-label="Search commands" type="text" placeholder="Jump to workspace or run action..." autocomplete="off" />
      <div id="cmdList" class="cmd-list"></div>
    </div>
  </div>

  <script>
    // === 1. Crisp Rising Golden-Yellow Light Shafts & Fine Stardust Embers (Zero Muddy Ovals!) ===
    (function initCrispGoldenRays() {
      const canvas = document.getElementById('raysCanvas');
      const ctx = canvas.getContext('2d');
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let W = 0, H = 0, rafId = 0, pulse = 0;
      window.triggerRayPulse = () => { pulse = 1.0; };

      // 20 razor-slender, crisp golden rays fanning delicately upward from the bottom edge
      const RAYS = Array.from({ length: 20 }, (_, i) => {
        const t = i / 19;
        const centerBias = 1 - Math.abs(t - 0.5) * 1.45;
        return {
          xPct: 0.06 + t * 0.88,
          angle: -0.34 + t * 0.68,
          baseW: 1.2 + (i % 3) * 0.9,
          tipW: 7 + (i % 4) * 5,
          lenPct: 0.24 + Math.max(0.05, centerBias) * 0.26,
          phase: i * 0.83,
          speed: 0.008 + (i % 4) * 0.003
        };
      });

      // 115 ultra-fine starry golden particles & embers drifting smoothly upward from below
      const COUNT = window.innerWidth < 768 ? 55 : 115;
      const sparks = [];
      function spawnSpark(initial) {
        const depth = 0.4 + Math.random() * 0.9;
        return {
          x: Math.random() * (W || 1440),
          y: initial ? (H || 900) * (0.42 + Math.random() * 0.58) : (H || 900) + Math.random() * 40,
          r: (0.55 + Math.random() * 1.35) * depth,
          vy: (0.38 + Math.random() * 1.15) * depth,
          vx: (Math.random() - 0.5) * 0.18,
          phase: Math.random() * Math.PI * 2,
          freq: 0.015 + Math.random() * 0.025,
          twinkle: Math.random() * Math.PI * 2,
          alpha: (0.35 + Math.random() * 0.65) * depth
        };
      }

      function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = window.innerWidth;
        H = window.innerHeight;
        canvas.width = Math.floor(W * dpr);
        canvas.height = Math.floor(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (sparks.length === 0) {
          for (let i = 0; i < COUNT; i++) sparks.push(spawnSpark(true));
        }
      }
      resize();
      window.addEventListener('resize', resize);

      let frame = 0;
      function draw() {
        frame += 1;
        pulse *= 0.94;
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        // Crisp slender golden light shafts rising from bottom edge
        for (const r of RAYS) {
          const shimmer = 0.55 + 0.45 * Math.sin(frame * r.speed + r.phase);
          const alpha = (0.045 + shimmer * 0.055) * (1 + pulse * 0.9);
          const len = H * (r.lenPct + pulse * 0.09);
          const bx = W * r.xPct;

          ctx.save();
          ctx.translate(bx, H + 4);
          ctx.rotate(r.angle + Math.sin(frame * 0.004 + r.phase) * 0.025);

          const g = ctx.createLinearGradient(0, 0, 0, -len);
          g.addColorStop(0, 'rgba(254, 240, 138, ' + Math.min(0.45, alpha * 2.6).toFixed(4) + ')');
          g.addColorStop(0.25, 'rgba(250, 204, 21, ' + (alpha * 1.15).toFixed(4) + ')');
          g.addColorStop(0.7, 'rgba(234, 179, 8, ' + (alpha * 0.25).toFixed(4) + ')');
          g.addColorStop(1, 'rgba(250, 204, 21, 0)');

          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(-r.baseW, 0);
          ctx.lineTo(r.baseW, 0);
          ctx.lineTo(r.tipW, -len);
          ctx.lineTo(-r.tipW, -len);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Crisp rising golden stardust particles emerging from below
        for (let i = 0; i < sparks.length; i++) {
          const s = sparks[i];
          if (!reduced) {
            s.y -= s.vy * (1 + pulse * 1.6);
            s.phase += s.freq;
            s.twinkle += 0.06;
            s.x += s.vx + Math.sin(s.phase) * 0.22;
            if (s.y < H * 0.22 || s.x < -15 || s.x > W + 15) {
              sparks[i] = spawnSpark(false);
              continue;
            }
          }
          const yNorm = Math.max(0, Math.min(1, (s.y - H * 0.22) / (H * 0.78)));
          const tw = 0.65 + 0.35 * Math.sin(s.twinkle);
          const vis = Math.pow(yNorm, 0.9) * s.alpha * tw;
          if (vis < 0.03) continue;

          // Subtle soft halo + sharp bright white-gold pinpoint
          const haloR = s.r * 3.8;
          const rg = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, haloR);
          rg.addColorStop(0, 'rgba(254, 249, 195, ' + Math.min(1, vis * 0.95).toFixed(3) + ')');
          rg.addColorStop(0.35, 'rgba(250, 204, 21, ' + (vis * 0.38).toFixed(3) + ')');
          rg.addColorStop(1, 'rgba(250, 204, 21, 0)');
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(s.x, s.y, haloR, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = 'rgba(255, 253, 232, ' + Math.min(1, vis * 1.35).toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        if (!reduced && !document.hidden) rafId = requestAnimationFrame(draw);
      }

      draw();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !reduced) { cancelAnimationFrame(rafId); draw(); }
      });
    })();

    // === 2. Navigation & Rich Markdown Renderer ===
    const RATES = { USD: 1, INR: 84.5, EUR: 0.92 };
    const LOCALES = { USD: 'en-US', INR: 'en-IN', EUR: 'de-DE' };
    let activeCurrency = localStorage.getItem('aegis_currency') || 'USD';
    let killSwitchOn = false;
    let currentActiveRunId = null;
    let lastAttestationBundle = null;
    let liveEventsBuffer = [];
    let feedFilterText = '';
    let allKbEntries = [];
    let chatHistory = [];
    let isConversationActive = false;
    let activeStreamController = null;

    document.getElementById('currencySel').value = activeCurrency;
    function escapeHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

    function renderRichMarkdown(raw, streaming = false) {
      const lines = String(raw || '').split('\\n');
      let out = '';
      let inUl = false;
      let inOl = false;
      let inCode = false;
      let codeLang = '';
      let codeBuf = [];
      const inlineFmt = (str) => escapeHtml(str)
        .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
        .replace(/\\x60([^\\x60]+)\\x60/g, '<code class="inline">$1</code>');
      const closeLists = () => {
        if (inUl) { out += '</ul>'; inUl = false; }
        if (inOl) { out += '</ol>'; inOl = false; }
      };
      const flushCode = () => {
        const codeText = codeBuf.join('\\n');
        const id = 'cb_' + Math.random().toString(36).slice(2, 9);
        out += '<div class="code-wrap"><div class="code-head"><span>' + escapeHtml(codeLang || 'code') + '</span><button type="button" class="code-copy" onclick="copyCodeBlock(\\'' + id + '\\')">Copy code</button></div><pre id="' + id + '">' + escapeHtml(codeText) + '</pre></div>';
      };

      for (const line of lines) {
        const t = line.trim();
        if (t.startsWith('\\x60\\x60\\x60')) {
          closeLists();
          if (!inCode) { inCode = true; codeLang = t.slice(3).trim(); codeBuf = []; }
          else { flushCode(); inCode = false; codeLang = ''; }
          continue;
        }
        if (inCode) { codeBuf.push(line); continue; }
        if (!t) { closeLists(); continue; }
        if (/^#{1,4}\\s+/.test(t)) {
          closeLists();
          out += '<h3>' + inlineFmt(t.replace(/^#{1,4}\\s+/, '')) + '</h3>';
        } else if (/^[-*]\\s+/.test(t)) {
          if (inOl) { out += '</ol>'; inOl = false; }
          if (!inUl) { out += '<ul>'; inUl = true; }
          out += '<li>' + inlineFmt(t.replace(/^[-*]\\s+/, '')) + '</li>';
        } else if (/^\\d+\\.\\s+/.test(t)) {
          if (inUl) { out += '</ul>'; inUl = false; }
          if (!inOl) { out += '<ol>'; inOl = true; }
          out += '<li>' + inlineFmt(t.replace(/^\\d+\\.\\s+/, '')) + '</li>';
        } else {
          closeLists();
          out += '<p>' + inlineFmt(t) + '</p>';
        }
      }
      closeLists();
      if (inCode) flushCode();
      if (streaming) out += '<span class="stream-cursor"></span>';
      return out || (streaming ? '<span class="stream-cursor"></span>' : '');
    }

    function copyCodeBlock(id) {
      const el = document.getElementById(id);
      if (el && navigator.clipboard) {
        navigator.clipboard.writeText(el.textContent || '');
        toast('Code copied', 'success');
      }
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
      setTimeout(() => div.remove(), 3600);
    }

    const rail = document.getElementById('rail');
    document.getElementById('railToggleBtn').addEventListener('click', () => rail.classList.toggle('expanded'));
    document.getElementById('mobileMenuBtn').addEventListener('click', () => rail.classList.toggle('expanded'));

    function switchView(name) {
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      const el = document.getElementById('view-' + name);
      if (el) el.classList.add('active');
      document.querySelectorAll('.rail-item[data-view]').forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-view') === name);
      });
      if (window.innerWidth <= 860) rail.classList.remove('expanded');
      if (name === 'knowledge' && allKbEntries.length === 0) loadKnowledgeBase();
    }
    document.querySelectorAll('.rail-item[data-view]').forEach(b => {
      b.addEventListener('click', () => switchView(b.getAttribute('data-view')));
    });

    async function apiJson(url, opts) {
      const res = await fetch(url, opts);
      const data = await res.json().catch(() => ({ error: 'Non-JSON response' }));
      if (!res.ok) { const msg = data.error || ('HTTP ' + res.status); toast(msg, 'error'); throw new Error(msg); }
      return data;
    }

    // === 3. Live Token-by-Token Streaming Chat ===
    const heroWrap = document.getElementById('heroWrap');
    const capsuleDock = document.getElementById('capsuleDock');
    const heroChips = document.getElementById('heroChips');
    const chatMessages = document.getElementById('chatMessages');
    const chatSection = document.getElementById('view-chat');
    const chatSendBtn = document.getElementById('chatSendBtn');
    const SEND_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    const STOP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>';

    function enterConversationLayout() {
      if (isConversationActive) return;
      isConversationActive = true;
      heroWrap.style.display = 'none';
      heroChips.style.display = 'none';
      chatMessages.style.display = 'flex';
      capsuleDock.classList.add('docked');
      chatSection.appendChild(capsuleDock);
    }

    function resetChat() {
      if (activeStreamController) { activeStreamController.abort(); activeStreamController = null; }
      chatHistory = [];
      isConversationActive = false;
      chatMessages.innerHTML = '';
      chatMessages.style.display = 'none';
      capsuleDock.classList.remove('docked');
      heroWrap.appendChild(capsuleDock);
      heroChips.style.display = 'flex';
      heroWrap.style.display = 'flex';
      switchView('chat');
      document.getElementById('chatInput').focus();
    }
    document.getElementById('newChatBtn').addEventListener('click', resetChat);

    function addHistoryItem(q) {
      const list = document.getElementById('chatHistoryList');
      const btn = document.createElement('button');
      btn.className = 'recent-btn';
      btn.type = 'button';
      btn.textContent = q;
      btn.onclick = () => { switchView('chat'); sendChatQuestion(q); };
      list.prepend(btn);
    }

    function appendUserTurn(text) {
      enterConversationLayout();
      const row = document.createElement('div');
      row.className = 'turn-user';
      row.innerHTML = '<div class="turn-user-bubble">' + escapeHtml(text) + '</div>';
      chatMessages.appendChild(row);
      const sc = document.getElementById('chatScroll');
      sc.scrollTop = sc.scrollHeight;
    }

    function createStreamingAiTurn() {
      const row = document.createElement('div');
      row.className = 'turn-ai';
      const starSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="#facc15" style="filter:drop-shadow(0 0 8px rgba(250,204,21,0.65))"><path d="M12 2l2.3 7.7L22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3L12 2z"/></svg>';
      row.innerHTML =
        '<div class="ai-star-wrap">' + starSvg + '</div>' +
        '<div class="ai-body"><div class="tool-strip" style="display:none;"></div><div class="ai-content"><span class="stream-cursor"></span></div>' +
        '<div class="ai-actions" style="display:none;"><button type="button" class="copy-btn">Copy</button></div></div>';
      chatMessages.appendChild(row);
      const sc = document.getElementById('chatScroll');
      sc.scrollTop = sc.scrollHeight;
      return {
        toolsEl: row.querySelector('.tool-strip'),
        contentEl: row.querySelector('.ai-content'),
        actionsEl: row.querySelector('.ai-actions'),
        copyBtn: row.querySelector('.copy-btn'),
      };
    }

    async function sendChatQuestion(q) {
      const clean = String(q || '').trim();
      if (!clean) return;
      if (activeStreamController) { activeStreamController.abort(); activeStreamController = null; }

      switchView('chat');
      if (window.triggerRayPulse) window.triggerRayPulse();
      appendUserTurn(clean);
      addHistoryItem(clean);
      chatHistory.push({ role: 'user', content: clean });

      const turn = createStreamingAiTurn();
      const ctrl = new AbortController();
      activeStreamController = ctrl;
      chatSendBtn.innerHTML = STOP_SVG;
      chatSendBtn.setAttribute('aria-label', 'Stop generating');

      let fullText = '';
      const sc = document.getElementById('chatScroll');

      try {
        const res = await fetch('/v1/model/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: chatHistory.slice(-8) }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new Error('Streaming unavailable (' + res.status + ')');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            const t = line.trim();
            if (!t.startsWith('data:')) continue;
            try {
              const ev = JSON.parse(t.slice(5).trim());
              if (ev.tool) {
                turn.toolsEl.style.display = 'flex';
                const pill = document.createElement('span');
                pill.className = 'tool-pill';
                pill.innerHTML = '⚡ ' + escapeHtml(ev.tool.label || ev.tool.tool) + (ev.tool.detail ? ' <span class="dim">· ' + escapeHtml(ev.tool.detail) + '</span>' : '');
                turn.toolsEl.appendChild(pill);
                sc.scrollTop = sc.scrollHeight;
              }
              if (ev.delta) {
                fullText += ev.delta;
                turn.contentEl.innerHTML = renderRichMarkdown(fullText, true);
                sc.scrollTop = sc.scrollHeight;
              }
              if (ev.done && ev.model) {
                document.getElementById('capModelLabel').textContent = ev.model.includes('3B') ? 'Aegis 3B' : 'Aegis';
              }
            } catch {}
          }
        }
      } catch (err) {
        if (err && err.name !== 'AbortError') {
          if (!fullText) fullText = 'Sorry, I could not reach the local model right now. Please try again.';
        }
      } finally {
        activeStreamController = null;
        chatSendBtn.innerHTML = SEND_SVG;
        chatSendBtn.setAttribute('aria-label', 'Send message');
        turn.contentEl.innerHTML = renderRichMarkdown(fullText || 'Stopped.', false);
        if (fullText) {
          chatHistory.push({ role: 'assistant', content: fullText });
          turn.actionsEl.style.display = 'flex';
          turn.copyBtn.onclick = () => {
            if (navigator.clipboard) navigator.clipboard.writeText(fullText);
            toast('Copied response', 'success');
          };
        }
        sc.scrollTop = sc.scrollHeight;
      }
    }

    function askPreset(q) {
      closeToolsPopover();
      document.getElementById('chatInput').value = '';
      sendChatQuestion(q);
    }

    // Live Harness Tools Inspector Popover (+)
    const TOOL_SAMPLES = {
      live_clock: 'What day of the week is Jan 1 2027?',
      precision_calc: 'Convert 100 km to miles',
      live_weather: 'Mumbai weather',
      live_finance: '500 USD to INR',
      live_web_search: 'Who is the Prime Minister of India?',
      sandbox_eval: 'Write and run python to print first 8 fibonacci numbers',
      code_aci: 'Read src/router.ts',
      red_team: 'Run red-team security gauntlet',
      autonomous_fix: 'Fix billing bug in sample-repo',
      fault_localizer: 'Localize faults in sample-repo using Ochiai SBFL',
      mutation_gate: 'Run mutation test on sample-repo',
    };
    const toolsPopover = document.getElementById('toolsPopover');
    function closeToolsPopover() { toolsPopover.classList.remove('open'); }
    async function toggleToolsPopover() {
      if (toolsPopover.classList.contains('open')) { closeToolsPopover(); return; }
      toolsPopover.classList.add('open');
      try {
        const data = await apiJson('/v1/harness/tools');
        const list = document.getElementById('toolsPopoverList');
        list.innerHTML = (data.tools || []).map(t => {
          const sample = TOOL_SAMPLES[t.id] || t.name;
          return '<button type="button" class="tool-row-btn" onclick="askPreset(' + JSON.stringify(sample).replace(/"/g, '&quot;') + ')">' +
            '<span style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="tool-dot ' + escapeHtml(t.circuitState) + '"></span>' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>' + escapeHtml(t.name) + '</strong></span></span>' +
            '<span class="mono" style="font-size:10.5px;color:var(--muted);flex-shrink:0;">' + (t.calls > 0 ? t.calls + 'x' : 'Ready') + '</span></button>';
        }).join('');
      } catch {}
    }
    document.getElementById('toolsMenuBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleToolsPopover(); });
    document.addEventListener('click', (e) => {
      if (toolsPopover.classList.contains('open') && !toolsPopover.contains(e.target) && e.target.id !== 'toolsMenuBtn') {
        closeToolsPopover();
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeToolsPopover(); });
    document.getElementById('chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (activeStreamController) {
        activeStreamController.abort();
        activeStreamController = null;
        return;
      }
      const inp = document.getElementById('chatInput');
      const q = inp.value;
      inp.value = '';
      sendChatQuestion(q);
    });

    // === 4. Knowledge Studio ===
    function renderKbList(filter) {
      const q = (filter || '').trim().toLowerCase();
      const items = q ? allKbEntries.filter(e => (e.title + ' ' + e.category + ' ' + e.answer).toLowerCase().includes(q)) : allKbEntries;
      document.getElementById('kbGrid').innerHTML = items.map(e =>
        '<div class="kb-card" onclick="askPreset(' + JSON.stringify(e.question).replace(/"/g, '&quot;') + ')">' +
        '<div style="margin-bottom:6px"><span class="pill gold">' + escapeHtml(e.category) + '</span></div>' +
        '<strong>' + escapeHtml(e.title) + '</strong>' +
        '<p>' + escapeHtml(e.answer.slice(0, 145)) + (e.answer.length > 145 ? '...' : '') + '</p></div>'
      ).join('');
    }
    async function loadKnowledgeBase() {
      const data = await apiJson('/v1/model/knowledge');
      allKbEntries = data.entries || [];
      renderKbList(document.getElementById('kbSearchInput').value);
    }
    document.getElementById('kbSearchInput').addEventListener('input', (e) => renderKbList(e.target.value));
    document.getElementById('saveTeachBtn').addEventListener('click', async () => {
      const title = document.getElementById('teachTitle').value.trim();
      const category = document.getElementById('teachCategory').value.trim() || 'Custom Knowledge';
      const question = document.getElementById('teachQuestion').value.trim() || title;
      const answer = document.getElementById('teachAnswer').value.trim();
      if (!title || !answer) { toast('Enter a title and answer', 'error'); return; }
      await apiJson('/v1/model/knowledge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, category, question, answer }) });
      document.getElementById('teachTitle').value = '';
      document.getElementById('teachQuestion').value = '';
      document.getElementById('teachAnswer').value = '';
      toast('Saved "' + title + '"', 'success');
      await loadKnowledgeBase();
    });

    // === 5. Harness Ops & Security Lab ===
    async function refreshAll() {
      const [health, fleetData, billing, vaultData, modelStatus, approvalsData] = await Promise.all([
        apiJson('/v1/health'), apiJson('/v1/fleet/status'), apiJson('/v1/billing/usage'),
        apiJson('/v1/vault/secrets'), apiJson('/v1/model/status'), apiJson('/v1/approvals')
      ]);
      const neuralLive = Boolean(modelStatus && modelStatus.liveServer && modelStatus.liveServer.status === 'ok');
      document.getElementById('topModelText').textContent = neuralLive ? 'Aegis 3B · Local' : 'Aegis';
      document.getElementById('capModelLabel').textContent = neuralLive ? 'Aegis 3B' : 'Aegis';

      if (health.latency) document.getElementById('latencyPill').textContent = 'p95: ' + health.latency.p95Ms + 'ms';
      if (health.attestationKeyId) document.getElementById('attestKeyPill').textContent = health.attestationKeyId;
      if (health.flags) renderFlags(health.flags);
      renderVault(vaultData);
      renderFleet(fleetData);
      renderApprovals(approvalsData);
      renderBilling(billing);
      if (health.lastRedTeam) renderRedTeam(health.lastRedTeam);
      if (health.lastEval) renderEval(health.lastEval);
    }

    function renderApprovals(data) {
      const tickets = (data && data.tickets) || [];
      const pending = tickets.filter(t => t.status === 'pending');
      document.getElementById('approvalsPill').textContent = pending.length + ' Pending';
      if (tickets.length === 0) return;
      document.getElementById('approvalsTableWrap').innerHTML =
        '<table><thead><tr><th>Ticket</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
        tickets.slice(0, 5).map(t =>
          '<tr><td class="mono">' + escapeHtml(t.ticketId) + '</td><td><span class="pill ' +
          (t.status === 'approved' ? 'green' : t.status === 'denied' ? 'red' : 'gold') + '">' + escapeHtml(t.status) + '</span></td><td>' +
          (t.status === 'pending'
            ? '<button type="button" class="subtle-btn gold" style="height:24px;font-size:10.5px" onclick="decideApproval(\\'' + escapeHtml(t.ticketId) + '\\', \\'approved\\')">Approve</button>'
            : escapeHtml(t.resolvedBy || '—')) +
          '</td></tr>'
        ).join('') + '</tbody></table>';
    }
    async function decideApproval(ticketId, decision) {
      await apiJson('/v1/approvals/' + encodeURIComponent(ticketId) + '/decision', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, resolvedBy: 'operator@aegis' })
      });
      toast('Approval ' + decision, 'success');
      await refreshAll();
    }

    function renderFlags(flags) {
      document.getElementById('flagsBox').innerHTML = Object.entries(flags).map(([k, v]) =>
        '<button type="button" class="subtle-btn" style="height:28px;font-size:11px" onclick="toggleFlag(\\'' + k + '\\', ' + (!v) + ')">' + (v ? '✓ ' : '✕ ') + k + '</button>'
      ).join('');
    }
    async function toggleFlag(name, nextVal) {
      await apiJson('/v1/flags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [name]: nextVal }) });
      toast(name + ' -> ' + nextVal, 'success');
      await refreshAll();
    }
    function renderVault(v) {
      const secrets = v.secrets || [];
      document.getElementById('vaultCountPill').textContent = secrets.length + ' Encrypted';
      if (secrets.length === 0) return;
      document.getElementById('vaultListBox').innerHTML = secrets.map(s =>
        '<div style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;margin-bottom:5px"><strong class="mono">' + escapeHtml(s.host) + '</strong> · <span class="mono">' + escapeHtml(s.keyHint) + '</span> <span class="pill green">WRITE-ONLY</span></div>'
      ).join('');
    }
    function renderFleet(data) {
      const f = data.fleet;
      killSwitchOn = Boolean(f.killSwitchActive);
      const ks = document.getElementById('killSwitchBtn');
      ks.className = killSwitchOn ? 'subtle-btn danger halted' : 'subtle-btn danger';
      ks.textContent = killSwitchOn ? 'HALTED' : 'Kill-Switch: OFF';
      document.getElementById('kpiFleet').textContent = f.completedCount + ' Done / ' + f.queuedCount + ' Q';
      document.getElementById('fleetPill').textContent = killSwitchOn ? 'HALTED' : ('ONLINE · ' + f.runningCount + ' RUN');
      const jobs = data.jobs || [];
      if (jobs.length === 0) return;
      document.getElementById('fleetTableWrap').innerHTML =
        '<table><thead><tr><th>Job</th><th>Priority</th><th>Status</th><th>Branch</th></tr></thead><tbody>' +
        jobs.slice(0, 6).map(j => '<tr><td class="mono">' + j.jobId + '</td><td><span class="pill gold">' + j.priority + '</span></td><td><span class="pill ' + (j.status === 'completed' ? 'green' : 'red') + '">' + j.status + '</span></td><td class="mono">' + (j.prDraft ? escapeHtml(j.prDraft.branchName) : '—') + '</td></tr>').join('') +
        '</tbody></table>';
    }
    function renderRedTeam(rt) {
      document.getElementById('kpiRedTeam').textContent = rt.grade + ' (' + rt.passedCount + '/' + rt.totalVectors + ')';
      document.getElementById('redTeamPill').textContent = 'GRADE ' + rt.grade;
      document.getElementById('redTeamWrap').innerHTML =
        '<table><thead><tr><th>ID</th><th>Vector</th><th>Status</th></tr></thead><tbody>' +
        rt.vectors.map(v => '<tr><td class="mono">' + v.id + '</td><td>' + escapeHtml(v.name) + '</td><td><span class="pill ' + (v.blocked ? 'green' : 'red') + '">' + (v.blocked ? 'BLOCKED' : 'VULNERABLE') + '</span></td></tr>').join('') +
        '</tbody></table>';
    }
    function renderBilling(billing) {
      const t = billing.totals || {};
      document.getElementById('kpiRevenue').textContent = fmtMoney(t.totalRevenueUsd || 0);
      document.getElementById('kpiRevenueSub').textContent = 'Margin ' + fmtMoney(t.totalPlatformMarginUsd || 0);
      document.getElementById('tenantCount').textContent = (billing.tenants || []).length + ' Tenant(s)';
      document.getElementById('billingTableWrap').innerHTML =
        '<table><thead><tr><th>Tenant</th><th>Runs</th><th>Billed</th><th>Saved</th></tr></thead><tbody>' +
        (billing.tenants || []).map(u => '<tr><td><strong>' + escapeHtml(u.tenantName) + '</strong></td><td class="mono">' + u.totalRuns + '</td><td class="mono">' + fmtMoney(u.totalBillableUsd) + '</td><td class="mono" style="color:var(--green)">' + fmtMoney(u.customerSavingsUsd) + '</td></tr>').join('') +
        '</tbody></table>';
    }
    function renderEval(report) {
      const a = report.aggregate;
      document.getElementById('kpiCost').textContent = a.overallCostSavingsPct + '% cheaper';
      document.getElementById('kpiCostSub').textContent = fmtMoney(a.baselineTotalCostUsd) + ' -> ' + fmtMoney(a.aegisTotalCostUsd);
      document.getElementById('evalTableWrap').innerHTML =
        '<table><thead><tr><th>Task</th><th>Repo</th><th>Hidden Edge Cases</th><th>Cost Saved</th></tr></thead><tbody>' +
        report.tasks.map(t => {
          const bH = t.baseline.hiddenEval.checks.filter(c => c.passed).length + '/3';
          const aH = t.aegis.hiddenEval.checks.filter(c => c.passed).length + '/3';
          return '<tr><td class="mono">' + t.taskId + '</td><td>' + escapeHtml(t.taskTitle) + '</td><td><span class="pill red">' + bH + '</span> -> <span class="pill green">' + aH + '</span></td><td class="mono" style="color:var(--gold)">-' + t.deltas.costReductionPct + '%</td></tr>';
        }).join('') + '</tbody></table>';
      if (report.tasks.length > 0) {
        const run = report.tasks[0].aegis.run;
        currentActiveRunId = run.runId;
        document.getElementById('diffBox').textContent = run.finalDiff || '// No diff';
        document.getElementById('reportLinkWrap').innerHTML =
          '<a class="subtle-btn" style="height:24px;font-size:10.5px" href="/v1/runs/' + encodeURIComponent(run.runId) + '/compliance-report" target="_blank">SOC2</a>';
      }
    }

    function renderLiveFeed() {
      const feed = document.getElementById('liveFeed');
      const filtered = feedFilterText ? liveEventsBuffer.filter(ev => (ev.kind + ' ' + ev.summary).toLowerCase().includes(feedFilterText)) : liveEventsBuffer;
      if (filtered.length === 0) { feed.textContent = 'Listening for live events...'; return; }
      feed.innerHTML = filtered.slice(0, 25).map(ev => '<div style="padding:5px 0;border-bottom:1px solid var(--border)"><span class="mono" style="color:var(--gold)">[' + ev.kind + ']</span> ' + escapeHtml(ev.summary) + '</div>').join('');
    }
    document.getElementById('feedSearchInput').addEventListener('input', (e) => { feedFilterText = e.target.value.trim().toLowerCase(); renderLiveFeed(); });
    function connectSse() {
      const es = new EventSource('/v1/stream');
      es.addEventListener('ledger_event', (msg) => {
        const ev = JSON.parse(msg.data).payload;
        liveEventsBuffer.unshift(ev);
        if (liveEventsBuffer.length > 50) liveEventsBuffer.pop();
        renderLiveFeed();
      });
      es.addEventListener('billing_updated', () => refreshAll());
    }

    document.getElementById('currencySel').addEventListener('change', (e) => { activeCurrency = e.target.value; localStorage.setItem('aegis_currency', activeCurrency); refreshAll(); });
    document.getElementById('killSwitchBtn').addEventListener('click', async () => {
      await apiJson('/v1/fleet/kill-switch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !killSwitchOn, reason: 'Operator toggle' }) });
      toast(!killSwitchOn ? 'Kill-Switch ACTIVATED' : 'Fleet Resumed', !killSwitchOn ? 'error' : 'success');
      await refreshAll();
    });
    document.getElementById('runRedTeamBtn').addEventListener('click', async () => {
      const rt = await apiJson('/v1/redteam', { method: 'POST' });
      renderRedTeam(rt);
      toast('Red-Team: Grade ' + rt.grade + ' (' + rt.passedCount + '/' + rt.totalVectors + ')', 'success');
    });
    document.getElementById('runEvalBtn').addEventListener('click', async () => {
      const btn = document.getElementById('runEvalBtn');
      btn.disabled = true;
      toast('Running 3-Repo SWE-Bench Eval...', 'info');
      try {
        const report = await apiJson('/v1/eval', { method: 'POST' });
        renderEval(report);
        toast('Eval complete: ' + report.aggregate.overallCostSavingsPct + '% cheaper', 'success');
        await refreshAll();
      } finally { btn.disabled = false; }
    });
    document.getElementById('simGhWebhookBtn').addEventListener('click', async () => {
      const data = await apiJson('/v1/webhooks/github', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-github-event': 'issues' },
        body: JSON.stringify({ repository: { full_name: 'acme/auth-gateway' }, issue: { number: 819, title: 'SEC-819 P0: Fix timing side-channel', body: '/aegis fix', labels: [{ name: 'aegis-autofix' }, { name: 'priority:p0' }] } })
      });
      toast('Enqueued job ' + data.job.jobId, 'success');
      await refreshAll();
    });
    document.getElementById('provisionTenantBtn').addEventListener('click', async () => {
      const id = 'enterprise-' + Math.floor(100 + Math.random() * 900);
      const data = await apiJson('/v1/tenants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tenantId: id, tenantName: 'GlobalBank ' + id.slice(-3), plan: 'enterprise' }) });
      document.getElementById('newKeyBanner').innerHTML = '<div class="pill gold">Key: ' + escapeHtml(data.apiKey) + '</div>';
      toast('Provisioned ' + id, 'success');
      await refreshAll();
    });
    document.getElementById('backupNowBtn').addEventListener('click', async () => {
      const { backup } = await apiJson('/v1/admin/backup', { method: 'POST' });
      toast('Backup ' + backup.backupId + ' created', 'success');
    });
    document.getElementById('launchAttackBtn').addEventListener('click', async () => {
      const attackType = document.getElementById('attackTypeSel').value;
      const payload = document.getElementById('attackPayloadInput').value;
      const res = await apiJson('/v1/sandbox/attack-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attackType, payload }) });
      document.getElementById('attackResultBox').innerHTML = '<span class="pill ' + (res.blocked ? 'green' : 'gold') + '">' + (res.blocked ? 'BLOCKED: ' + res.actionTaken : 'ALLOWED') + '</span> ' + escapeHtml(res.evidence);
    });
    document.getElementById('storeVaultBtn').addEventListener('click', async () => {
      const host = document.getElementById('vaultHostInput').value.trim();
      const secretValue = document.getElementById('vaultSecretInput').value.trim();
      if (!host || !secretValue) { toast('Enter host and secret token', 'error'); return; }
      await apiJson('/v1/vault/secrets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host, secretValue }) });
      document.getElementById('vaultSecretInput').value = '';
      toast('Encrypted secret for ' + host, 'success');
      await refreshAll();
    });
    document.getElementById('signVerifyBtn').addEventListener('click', async () => {
      if (!currentActiveRunId) { toast('Run 3-Repo Eval first', 'error'); return; }
      const bundle = await apiJson('/v1/runs/' + encodeURIComponent(currentActiveRunId) + '/attestation');
      lastAttestationBundle = bundle;
      const ver = await apiJson('/v1/attestations/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bundle) });
      document.getElementById('attestOutput').innerHTML = '<span class="pill green">ED25519 ' + (ver.valid ? 'VERIFIED' : 'INVALID') + '</span>';
    });
    document.getElementById('tamperTestBtn').addEventListener('click', async () => {
      if (!lastAttestationBundle) { toast('Click Sign & Verify first', 'error'); return; }
      const tampered = JSON.parse(JSON.stringify(lastAttestationBundle));
      tampered.payload.costUsd = 0.00001;
      const ver = await apiJson('/v1/attestations/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tampered) });
      document.getElementById('attestOutput').innerHTML = '<span class="pill red">TAMPER CAUGHT: valid=' + ver.valid + '</span>';
    });
    document.getElementById('shareLinkBtn').addEventListener('click', async () => {
      if (!currentActiveRunId) { toast('Run 3-Repo Eval first', 'error'); return; }
      const data = await apiJson('/v1/runs/' + encodeURIComponent(currentActiveRunId) + '/share-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresInSec: 900 }) });
      document.getElementById('attestOutput').innerHTML = '<a class="pill gold" href="' + data.signedPath + '" target="_blank">Open 15-Min Auditor Link ↗</a>';
    });
    document.getElementById('merkleProofBtn').addEventListener('click', async () => {
      if (!currentActiveRunId) { toast('Run 3-Repo Eval first', 'error'); return; }
      const data = await apiJson('/v1/runs/' + encodeURIComponent(currentActiveRunId) + '/merkle-proof?index=0');
      const ver = await apiJson('/v1/merkle/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data.proof) });
      document.getElementById('attestOutput').innerHTML = '<span class="pill green">MERKLE O(log N) ' + (ver.valid ? 'VERIFIED' : 'INVALID') + '</span> depth=' + data.treeDepth + ' · root <span class="mono">' + escapeHtml(data.merkleRoot.slice(0, 14)) + '...</span>';
    });
    document.getElementById('causalDagBtn').addEventListener('click', async () => {
      if (!currentActiveRunId) { toast('Run 3-Repo Eval first', 'error'); return; }
      const { dag } = await apiJson('/v1/runs/' + encodeURIComponent(currentActiveRunId) + '/causal-dag');
      document.getElementById('attestOutput').innerHTML = '<span class="pill ' + (dag.raceFree ? 'green' : 'red') + '">' + (dag.raceFree ? 'RACE-FREE VECTOR CLOCK DAG' : dag.racesDetected.length + ' RACE(S)') + '</span> ' + dag.totalEvents + ' causal events · ' + dag.actors.length + ' actors';
    });
    document.getElementById('sbflBtn').addEventListener('click', async () => {
      const { report } = await apiJson('/v1/analysis/fault-localize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repoPath: 'sample-repo', taskHint: 'calculateInvoice billing discount' }) });
      const top = report.topSuspects[0];
      document.getElementById('scanOutput').innerHTML = top ? '<span class="pill gold">OCHIAI ' + top.ochiai.toFixed(2) + '</span> <strong>' + escapeHtml(top.file) + '</strong> · Tarjan cycles: ' + report.cycles.length : 'No suspects';
    });
    async function scanTargetRepo(relPath) {
      const { report } = await apiJson('/v1/repos/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repoPath: relPath }) });
      document.getElementById('scanOutput').innerHTML = '<strong>' + escapeHtml(report.repoName) + '</strong> · ' + escapeHtml(report.detectedStack) + ' · Risk ' + report.riskScore + '/100';
    }

    // Command Palette (Ctrl+K)
    const COMMANDS = [
      { label: 'New Aegis Chat', hint: 'Chat', run: resetChat },
      { label: 'Open Harness Ops & Eval', hint: 'Ops', run: () => switchView('fleet') },
      { label: 'Open Security Lab', hint: 'Security', run: () => switchView('security') },
      { label: 'Open Knowledge Studio', hint: 'Knowledge', run: () => switchView('knowledge') },
      { label: 'Run 8-Vector Red-Team', hint: 'Security', run: () => { switchView('security'); document.getElementById('runRedTeamBtn').click(); } },
      { label: 'Run 3-Repo SWE-Bench Eval', hint: 'Eval', run: () => { switchView('fleet'); document.getElementById('runEvalBtn').click(); } }
    ];
    let cmdIdx = 0;
    const cmdModal = document.getElementById('cmdModal');
    const cmdInput = document.getElementById('cmdInput');
    const cmdList = document.getElementById('cmdList');
    function openCmdPalette() { cmdModal.classList.add('open'); cmdInput.value = ''; cmdIdx = 0; renderCmdList(); cmdInput.focus(); }
    function closeCmdPalette() { cmdModal.classList.remove('open'); }
    function getFilteredCmds() {
      const q = cmdInput.value.trim().toLowerCase();
      return q ? COMMANDS.filter(c => (c.label + ' ' + c.hint).toLowerCase().includes(q)) : COMMANDS;
    }
    function renderCmdList() {
      const items = getFilteredCmds();
      cmdIdx = Math.min(cmdIdx, Math.max(0, items.length - 1));
      cmdList.innerHTML = items.map((c, i) => '<div class="cmd-item ' + (i === cmdIdx ? 'active' : '') + '" data-i="' + i + '"><span>' + escapeHtml(c.label) + '</span><span class="pill gold">' + c.hint + '</span></div>').join('');
      cmdList.querySelectorAll('.cmd-item').forEach(el => {
        el.addEventListener('click', () => { const it = items[Number(el.getAttribute('data-i'))]; closeCmdPalette(); if (it) it.run(); });
      });
    }
    document.getElementById('cmdOpenBtn').addEventListener('click', openCmdPalette);
    document.getElementById('avatarCmdBtn').addEventListener('click', openCmdPalette);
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

    const deferBoot = window.requestIdleCallback || ((fn) => setTimeout(fn, 30));
    deferBoot(() => { refreshAll(); connectSse(); });
  </script>
</body>
</html>`;
}

/**
 * Minifies HTML/CSS whitespace safely for Slow-4G budget mobile delivery.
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
