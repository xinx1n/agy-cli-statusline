import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const RESET = "\x1b[0m";

const fg = (code, s) => `\x1b[38;5;${code}m${s}${RESET}`;
const boldFg = (code, s) => `\x1b[1;38;5;${code}m${s}${RESET}`;
const dim = (s) => fg(244, s);
const veryDim = (s) => fg(238, s);

function stripAnsi(s) {
  return s.replace(ANSI_RE, "");
}

function charVisualWidth(cp) {
  // Combining marks
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0x200d
  ) {
    return 0;
  }
  // Wide / Fullwidth / CJK / common Emoji ranges
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

function visualWidth(s) {
  if (typeof Bun !== "undefined" && typeof Bun.stringWidth === "function") {
    return Bun.stringWidth(s);
  }
  const clean = stripAnsi(s);
  let width = 0;
  for (const ch of clean) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) {
      width += charVisualWidth(cp);
    }
  }
  return width;
}

function truncateVisual(str, maxCols) {
  if (!str) return "";
  if (visualWidth(str) <= maxCols) return str;
  const limit = Math.max(0, maxCols - 1);
  let out = "";
  let w = 0;
  for (const ch of str) {
    const cw = visualWidth(ch);
    if (w + cw > limit) break;
    out += ch;
    w += cw;
  }
  return out + "…";
}

async function readJsonStdin() {
  try {
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!raw || !raw.trim()) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readSettings() {
  const settingsPath =
    process.env.STATUSLINE_SETTINGS_PATH ||
    path.join(os.homedir(), ".gemini", "antigravity-cli", "settings.json");
  try {
    return JSON.parse(fs.readFileSync(settingsPath, "utf8")) || {};
  } catch {
    return {};
  }
}

const STATE_MAP = {
  idle: `${fg(114, "●")} ${fg(248, "READY")}`,
  working: boldFg(81, "◉ WORK"),
  running: boldFg(81, "◉ WORK"),
  tool_use: boldFg(177, "▸ TOOL"),
  reviewing: boldFg(221, "◈ REVIEW"),
  thinking: boldFg(141, "◆ THINK"),
  error: boldFg(203, "× ERR"),
  initializing: dim("○ INIT"),
  authenticating: dim("○ AUTH"),
};

function formatState(payload) {
  if (payload.tool_confirmation_pending === true) {
    return boldFg(214, "▲ CONFIRM");
  }
  const state = String(payload.agent_state || "idle").toLowerCase();
  return Object.hasOwn(STATE_MAP, state)
    ? STATE_MAP[state]
    : boldFg(75, `● ${state.toUpperCase()}`);
}

function normalizeEffort(effort, compact) {
  const raw = String(effort || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "minimal") return "Min";
  if (raw === "low") return compact ? "L" : "Low";
  if (raw === "medium" || raw === "med") return compact ? "M" : "Med";
  if (raw === "high") return compact ? "H" : "High";
  if (raw === "xhigh" || raw === "extra high") return compact ? "XH" : "XHigh";
  if (raw === "max") return "Max";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function colorEffort(label, raw) {
  const r = String(raw || "").trim().toLowerCase();
  if (r === "high" || r === "xhigh" || r === "extra high" || r === "max") {
    return fg(117, label);
  }
  if (r === "medium" || r === "med") {
    return fg(152, label);
  }
  return fg(246, label);
}

function parseModelAndEffort(raw, stripPrefix) {
  let text = String(raw || "").trim();
  let effort = "";
  const m = text.match(
    /(.*?)\s*\((minimal|low|medium|med|high|xhigh|extra high|max)\)\s*$/i
  );
  if (m) {
    text = m[1].trim();
    effort = m[2].trim();
  }
  if (stripPrefix) {
    text = text
      .replace(/^Gemini\s+\d+(?:\.\d+)?\s+/i, "")
      .replace(/^Gemini\s+/i, "")
      .replace(/^Claude\s+/i, "")
      .trim();
  }
  return { name: text, effort };
}

function formatModel(payload, settings, compactEffort) {
  const displayName = String(payload.model?.display_name || "Unknown");
  const payloadEffort = String(payload.model?.effort || "");

  if (/^orchestrator\b/i.test(displayName)) {
    const orch = settings.orchestrator || {};
    let pName;
    let pEffort;
    if (typeof orch.planner === "string" && orch.planner.trim()) {
      const parsed = parseModelAndEffort(orch.planner, true);
      pName = parsed.name || "Planner";
      pEffort = parsed.effort || payloadEffort || "high";
    } else {
      const m = displayName.match(/\(([^)]+)\)/);
      pName = m ? m[1].trim() : "Planner";
      pEffort = payloadEffort || "high";
    }

    let eName = null;
    let eEffort = "";
    if (typeof orch.executor === "string" && orch.executor.trim()) {
      const parsed = parseModelAndEffort(orch.executor, true);
      eName = parsed.name || null;
      eEffort = parsed.effort || "high";
    }

    const pEffStr = colorEffort(normalizeEffort(pEffort, compactEffort), pEffort);
    if (eName) {
      const eEffStr = colorEffort(
        normalizeEffort(eEffort, compactEffort),
        eEffort
      );
      if (pName.toLowerCase() === eName.toLowerCase()) {
        return `${fg(141, "Orch")} ${boldFg(255, pName)}${dim("(")}${pEffStr}${fg(242, "→")}${eEffStr}${dim(")")}`;
      }
      return `${fg(141, "Orch")} ${boldFg(255, pName)}${dim("(")}${pEffStr}${dim(")")}${fg(242, "→")}${boldFg(255, eName)}${dim("(")}${eEffStr}${dim(")")}`;
    }
    return `${fg(141, "Orch")} ${boldFg(255, pName)}${dim("(")}${pEffStr}${dim(")")}`;
  }

  const parsed = parseModelAndEffort(displayName, false);
  const eff = parsed.effort || payloadEffort;
  if (eff) {
    return `${boldFg(255, parsed.name)} ${dim("(")}${colorEffort(normalizeEffort(eff, compactEffort), eff)}${dim(")")}`;
  }
  return boldFg(255, displayName);
}

function formatWorkspace(payload, showBranch) {
  const dir = payload.workspace?.current_dir || payload.cwd || "";
  const dirName = dir ? truncateVisual(path.basename(dir) || dir, 24) : "";
  let out = dirName ? fg(110, dirName) : "";
  if (showBranch && payload.vcs?.branch) {
    const branch = truncateVisual(String(payload.vcs.branch), 16);
    const dirty = payload.vcs.dirty ? fg(214, "*") : "";
    const branchStr = `${dim("(")}${fg(73, branch)}${dirty}${dim(")")}`;
    out = out ? `${out} ${branchStr}` : branchStr;
  }
  return out;
}

function formatTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n === 1_048_576) return "1M";
  if (n === 2_097_152) return "2M";
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return k >= 10
      ? `${Math.round(k)}k`
      : `${k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(n));
}

function formatContext(payload, showBar, showTokens = true) {
  const rawPct = Number(payload.context_window?.used_percentage ?? 0);
  const pct = Number.isFinite(rawPct) ? Math.max(0, rawPct) : 0;
  const colorFn =
    pct >= 80
      ? (s) => boldFg(203, s)
      : pct >= 50
        ? (s) => fg(214, s)
        : (s) => fg(114, s);

  let bar = "";
  if (showBar) {
    const filled = Math.max(0, Math.min(5, Math.round(pct / 20)));
    bar = `${colorFn("▰".repeat(filled))}${veryDim("▱".repeat(5 - filled))} `;
  }
  let tokensPart = "";
  const windowSize = Number(payload.context_window?.context_window_size ?? 0);
  if (showTokens && Number.isFinite(windowSize) && windowSize > 0) {
    const usedTokens = Math.round((pct / 100) * windowSize);
    tokensPart = ` ${dim(`${formatTokens(usedTokens)}/${formatTokens(windowSize)}`)}`;
  }
  return `${dim("ctx")} ${bar}${colorFn(`${pct.toFixed(1)}%`)}${tokensPart}`;
}

function formatCacheHit(payload) {
  const u = payload.context_window?.current_usage;
  if (!u || typeof u !== "object") return "";
  const cacheRead = Number(u.cache_read_input_tokens ?? 0);
  const cacheCreate = Number(u.cache_creation_input_tokens ?? 0);
  const input = Number(u.input_tokens ?? 0);
  if (!Number.isFinite(cacheRead) || cacheRead <= 0) return "";
  const total =
    cacheRead +
    (Number.isFinite(cacheCreate) && cacheCreate > 0 ? cacheCreate : 0) +
    (Number.isFinite(input) && input > 0 ? input : 0);
  if (total <= 0) return "";
  const pct = Math.max(0, Math.min(100, Math.round((cacheRead / total) * 100)));
  const coloredPct =
    pct >= 70
      ? fg(114, `${pct}%`)
      : pct >= 30
        ? fg(152, `${pct}%`)
        : fg(214, `${pct}%`);
  return `${dim("cache")} ${coloredPct}`;
}

function getResetTimestamp(bucket, nowMs) {
  if (!bucket || typeof bucket !== "object") return null;
  if (typeof bucket.reset_time === "string" && bucket.reset_time.trim()) {
    const ts = Date.parse(bucket.reset_time);
    if (Number.isFinite(ts) && ts > nowMs) {
      return ts;
    }
  }
  if (
    typeof bucket.reset_in_seconds === "number" &&
    Number.isFinite(bucket.reset_in_seconds) &&
    bucket.reset_in_seconds > 0
  ) {
    return nowMs + Math.floor(bucket.reset_in_seconds) * 1000;
  }
  return null;
}

function formatResetTime(ts, nowMs) {
  if (ts == null) return "";
  const dt = new Date(ts);
  const now = new Date(nowMs);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return `${hh}:${mm}`;
  }
  const mo = String(dt.getMonth() + 1).padStart(2, "0");
  const da = String(dt.getDate()).padStart(2, "0");
  return `${mo}-${da} ${hh}:${mm}`;
}

function formatQuota(payload, showReset = true, nowMs = Date.now()) {
  const quota = payload.quota || {};
  const displayName = String(payload.model?.display_name || "");
  const keys = Object.keys(quota);
  const is3p =
    /claude|anthropic|opus|sonnet|haiku/i.test(displayName) &&
    (quota["3p-5h"] || quota["3p-weekly"]);

  const key5h = is3p
    ? "3p-5h"
    : quota["gemini-5h"]
      ? "gemini-5h"
      : keys.find((k) => k.endsWith("-5h"));
  const keyWk = is3p
    ? "3p-weekly"
    : quota["gemini-weekly"]
      ? "gemini-weekly"
      : keys.find((k) => k.endsWith("-weekly"));

  const formatBucket = (label, bucket) => {
    if (!bucket || bucket.remaining_fraction == null) {
      return `${dim(label)} ${dim("-")}`;
    }
    const pct = Math.round(Number(bucket.remaining_fraction) * 100);
    const pctStr = `${pct}%`;
    const coloredPct =
      pct < 20
        ? boldFg(203, pctStr)
        : pct < 50
          ? fg(214, pctStr)
          : fg(114, pctStr);
    const rs = showReset
      ? formatResetTime(getResetTimestamp(bucket, nowMs), nowMs)
      : "";
    return `${dim(label)} ${coloredPct}${rs ? ` ${dim(`↻ ${rs}`)}` : ""}`;
  };

  return `${formatBucket("5h", key5h ? quota[key5h] : null)} ${veryDim("/")} ${formatBucket("7d", keyWk ? quota[keyWk] : null)}`;
}

function formatSubagents(payload) {
  if (!Array.isArray(payload.subagents)) return "";
  const terminalStatuses = new Set([
    "done",
    "completed",
    "failed",
    "cancelled",
    "killed",
  ]);
  const activeCount = payload.subagents.filter(
    (s) => !terminalStatuses.has(String(s?.status || "").toLowerCase())
  ).length;
  return activeCount > 0 ? fg(81, `✦${activeCount}`) : "";
}

function formatCost(payload) {
  const usd = Number(payload.cost?.total_usd ?? 0);
  if (Number.isFinite(usd) && usd >= 0.005) {
    return fg(221, `$${usd.toFixed(2)}`);
  }
  return "";
}

function formatMode(payload) {
  const mode = String(payload.cycle_mode || "").trim() || "default";
  const lower = mode.toLowerCase();
  if (lower === "auto") return fg(109, "auto");
  if (lower === "plan") return fg(141, "plan");
  if (lower === "yolo" || lower === "bypass") return fg(214, mode);
  if (lower === "accept_edits" || lower === "accept-edits") return fg(110, mode);
  return fg(245, mode);
}

const SEP = ` ${veryDim("│")} `;

function justifyRow(left, right, width) {
  if (!right) return " " + left;
  if (!left) {
    const pad = Math.max(0, width - visualWidth(right));
    return " " + " ".repeat(pad) + right;
  }
  const gap = width - visualWidth(left) - visualWidth(right);
  if (gap >= 2) {
    return " " + left + " ".repeat(gap) + right;
  }
  return " " + left + SEP + right;
}

function buildLine1(payload, settings, usableWidth) {
  const tiers = [
    { compactEffort: false, showCache: true, showMode: true },
    { compactEffort: true, showCache: true, showMode: true },
    { compactEffort: true, showCache: false, showMode: true },
    { compactEffort: true, showCache: false, showMode: false },
  ];

  let right = "";
  for (const tier of tiers) {
    right = [
      formatState(payload),
      formatModel(payload, settings, tier.compactEffort),
      tier.showCache ? formatCacheHit(payload) : "",
      formatSubagents(payload),
      formatCost(payload),
      tier.showMode ? formatMode(payload) : "",
    ]
      .filter(Boolean)
      .join(SEP);
    if (visualWidth(right) <= usableWidth) break;
  }

  return justifyRow("", right, usableWidth);
}

function buildLine2(payload, usableWidth, nowMs) {
  const tiers = [
    { showBar: true, showTokens: true, showReset: true },
    { showBar: true, showTokens: false, showReset: true },
    { showBar: false, showTokens: false, showReset: true },
    { showBar: false, showTokens: false, showReset: false },
  ];

  let right = "";
  for (const tier of tiers) {
    right = [
      formatContext(payload, tier.showBar, tier.showTokens),
      formatQuota(payload, tier.showReset, nowMs),
    ]
      .filter(Boolean)
      .join(SEP);
    if (visualWidth(right) + 26 <= usableWidth) break;
  }

  const rightReserve = right ? visualWidth(right) + 2 : 0;
  let ws = formatWorkspace(payload, true);
  let overhead = (ws ? visualWidth(ws) + 3 : 0) + rightReserve;

  if (usableWidth - overhead < 12) {
    ws = formatWorkspace(payload, false);
    overhead = (ws ? visualWidth(ws) + 3 : 0) + rightReserve;
  }
  if (usableWidth - overhead < 8) {
    ws = "";
    overhead = rightReserve;
  }

  const titleBudget = usableWidth - overhead;
  const title =
    titleBudget >= 6
      ? fg(
          248,
          truncateVisual(
            String(payload.conversation_title || "New chat"),
            titleBudget
          )
        )
      : "";
  const left = [ws, title].filter(Boolean).join(SEP);
  return justifyRow(left, right, usableWidth);
}

const payload = await readJsonStdin();
if (!payload) process.exit(0);

const settings = readSettings();
const termWidth = Number(payload.terminal_width) || 100;
const usableWidth = Math.max(20, termWidth - 2);
const nowMs = Date.now();

const line1 = buildLine1(payload, settings, usableWidth);
const line2 = buildLine2(payload, usableWidth, nowMs);

process.stdout.write(`${line1}\n${line2}\n`);
