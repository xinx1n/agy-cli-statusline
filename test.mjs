import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, "statusline.mjs");

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const stripAnsi = (s) => s.replace(ANSI_RE, "");

function charWidth(cp) {
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0x200d
  ) {
    return 0;
  }
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff)
  ) {
    return 2;
  }
  return 1;
}

function measureWidth(s) {
  if (typeof Bun !== "undefined" && typeof Bun.stringWidth === "function") {
    return Bun.stringWidth(s);
  }
  let w = 0;
  for (const ch of stripAnsi(s)) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) w += charWidth(cp);
  }
  return w;
}

function fmtLocal(ts, nowMs) {
  const dt = new Date(ts);
  const now = new Date(nowMs);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  if (
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()
  ) {
    return `${hh}:${mm}`;
  }
  const mo = String(dt.getMonth() + 1).padStart(2, "0");
  const da = String(dt.getDate()).padStart(2, "0");
  return `${mo}-${da} ${hh}:${mm}`;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-cli-statusline-test-"));
const writeSettings = (obj) => {
  const p = path.join(tmpDir, "settings.json");
  fs.writeFileSync(p, JSON.stringify(obj), "utf8");
  return p;
};

const run = (input, settingsPath) => {
  const res = spawnSync(process.execPath, [SCRIPT_PATH], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    env: { ...process.env, STATUSLINE_SETTINGS_PATH: settingsPath },
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `stderr: ${res.stderr}`);
  const lines = res.stdout ? res.stdout.replace(/\n$/, "").split("\n") : [];
  const plain = lines.map(stripAnsi);
  const widths = plain.map(measureWidth);
  return { raw: lines, plain, widths };
};

try {
  const defaultSettings = writeSettings({
    model: "Orchestrator (Neon)",
    orchestrator: {
      executor: "Gemini 4 Hydrogen (Medium)",
    },
  });

  const now = Date.now();
  const sameDayFuture = new Date(now + 10 * 60 * 1000);
  const crossDayFuture = new Date(now + 2 * 86400 * 1000 + 3 * 3600 * 1000);
  const expectedSameDay = fmtLocal(sameDayFuture.getTime(), now);
  const expectedCrossDay = fmtLocal(crossDayFuture.getTime(), now);

  // 1. Wide 160-col Layout A
  {
    const r = run(
      {
        terminal_width: 160,
        agent_state: "idle",
        model: { display_name: "Orchestrator (Neon)" },
        workspace: { current_dir: "/Users/demo/.gemini/antigravity-cli" },
        conversation_title: "Agy CLI Statusline Optimization",
        context_window: {
          used_percentage: 29.6,
          context_window_size: 1000000,
          current_usage: {
            input_tokens: 14000,
            cache_read_input_tokens: 86000,
            cache_creation_input_tokens: 0,
          },
        },
        quota: {
          "gemini-5h": {
            remaining_fraction: 0.82,
            reset_time: sameDayFuture.toISOString(),
          },
          "gemini-weekly": {
            remaining_fraction: 0.07,
            reset_time: crossDayFuture.toISOString(),
          },
        },
        cost: { total_usd: 0 },
        cycle_mode: "auto",
      },
      defaultSettings
    );
    assert.equal(r.plain.length, 2);
    assert.equal(r.widths[0], 159);
    assert.equal(r.widths[1], 159);
    assert.ok(r.plain[0].startsWith("   "));
    assert.ok(r.plain[0].endsWith("● READY │ Orch Neon(High)→Hydrogen(Med) │ cache 86% │ auto"));
    assert.ok(r.plain[1].startsWith(" antigravity-cli │ Agy CLI Statusline Optimization"));
    assert.ok(
      r.plain[1].endsWith(
        `ctx ▰▱▱▱▱ 29.6% 296k/1M │ 5h 82% ↻ ${expectedSameDay} / 7d 7% ↻ ${expectedCrossDay}`
      )
    );
    assert.ok(r.raw[0].includes("\x1b[38;5;114m86%\x1b[0m"));
    assert.ok(r.raw[1].includes("\x1b[1;38;5;203m7%\x1b[0m"));
  }

  // 2. 120-col with git dirty branch, active subagents, non-zero cost, reset_in_seconds fallback
  {
    const r = run(
      {
        terminal_width: 120,
        agent_state: "working",
        model: { display_name: "Orchestrator (Neon)", effort: "high" },
        workspace: { current_dir: "/Users/demo/repos/my-app" },
        vcs: { branch: "main", dirty: true },
        conversation_title: "重构状态栏布局",
        context_window: { used_percentage: 55.2 },
        quota: {
          "gemini-5h": { remaining_fraction: 0.45, reset_in_seconds: 3600 },
          "gemini-weekly": {
            remaining_fraction: 0.65,
            reset_in_seconds: 2 * 86400,
          },
        },
        subagents: [{ status: "running" }, { status: "waiting" }, { status: "done" }],
        cost: { total_usd: 0.15 },
        cycle_mode: "plan",
      },
      defaultSettings
    );
    assert.equal(r.plain.length, 2);
    assert.equal(r.widths[0], 119);
    assert.equal(r.widths[1], 119);
    assert.ok(
      r.plain[0].endsWith("◉ WORK │ Orch Neon(High)→Hydrogen(Med) │ ✦2 │ $0.15 │ plan")
    );
    assert.ok(r.plain[1].startsWith(" my-app (main*) │ 重构状态栏布局"));
    assert.ok(r.plain[1].includes("ctx ▰▰▰▱▱ 55.2% │ 5h 45% ↻ "));
    assert.ok(r.plain[1].includes("/ 7d 65% ↻ "));
  }

  // 3. Narrow 78-col degradation
  {
    const r = run(
      {
        terminal_width: 78,
        agent_state: "idle",
        model: { display_name: "Orchestrator (Neon)" },
        workspace: { current_dir: "/Users/demo/.gemini/antigravity-cli" },
        conversation_title:
          "这是一段非常非常非常非常非常非常非常非常非常非常非常长的对话标题用于测试窄屏截断效果",
        context_window: { used_percentage: 22.5 },
        quota: {
          "gemini-5h": {
            remaining_fraction: 0.87,
            reset_time: sameDayFuture.toISOString(),
          },
          "gemini-weekly": {
            remaining_fraction: 0.08,
            reset_time: crossDayFuture.toISOString(),
          },
        },
        cost: { total_usd: 0 },
        cycle_mode: "auto",
      },
      defaultSettings
    );
    assert.equal(r.plain.length, 2);
    assert.ok(r.widths[0] <= 78);
    assert.ok(r.widths[1] <= 78);
    assert.ok(r.plain[1].includes("…"));
    assert.ok(!r.plain[1].includes("▰") && !r.plain[1].includes("▱"));
  }

  // 4. Explicit planner override
  {
    const s = writeSettings({
      orchestrator: {
        planner: "Gemini 4 Carbon (XHigh)",
        executor: "Gemini 4 Hydrogen (Low)",
      },
    });
    const r = run(
      {
        terminal_width: 120,
        agent_state: "thinking",
        model: { display_name: "Orchestrator (Carbon)" },
        workspace: { current_dir: "/Users/demo/project" },
        conversation_title: "Planner Override",
        context_window: { used_percentage: 10 },
        quota: {},
      },
      s
    );
    assert.ok(r.plain[0].includes("◆ THINK │ Orch Carbon(XHigh)→Hydrogen(Low)"));
  }

  // 5. Same-model planner & executor
  {
    const s = writeSettings({
      orchestrator: {
        planner: "Gemini 4 Neon (High)",
        executor: "Gemini 4 Neon (Medium)",
      },
    });
    const r = run(
      {
        terminal_width: 120,
        agent_state: "idle",
        model: { display_name: "Orchestrator (Neon)" },
        workspace: { current_dir: "/Users/demo/project" },
        conversation_title: "Same Model",
        context_window: { used_percentage: 0 },
        quota: {},
      },
      s
    );
    assert.ok(r.plain[0].includes("Orch Neon(High→Med)"));
  }

  // 6. Regular model with model.effort
  {
    const r = run(
      {
        terminal_width: 120,
        tool_confirmation_pending: true,
        agent_state: "working",
        model: { display_name: "Gemini 4 Hydrogen", effort: "medium" },
        workspace: { current_dir: "/Users/demo/project" },
        conversation_title: "Regular Model",
        context_window: { used_percentage: 85.4 },
        quota: {},
      },
      defaultSettings
    );
    assert.ok(r.plain[0].includes("▲ CONFIRM │ Gemini 4 Hydrogen (Med)"));
    assert.ok(r.plain[1].includes("ctx ▰▰▰▰▱ 85.4%"));
  }

  // 7. Windows drive-root fallback (when path.win32/posix handles C:\)
  {
    const r = run(
      {
        terminal_width: 120,
        agent_state: "idle",
        model: { display_name: "Gemini 4 Neon" },
        workspace: { current_dir: "C:\\" },
        conversation_title: "Drive Root",
        context_window: { used_percentage: 5 },
        quota: {},
      },
      defaultSettings
    );
    assert.ok(r.plain[1].startsWith(" C:\\ │ Drive Root"));
  }

  // 8. Empty stdin exits cleanly with no output
  {
    const r = run("", defaultSettings);
    assert.equal(r.plain.length, 0);
  }

  // 9. Missing conversation_title falls back to "New chat" and omitted cycle_mode falls back to "default"
  {
    const r = run(
      {
        terminal_width: 120,
        agent_state: "idle",
        model: { display_name: "Gemini 4 Neon" },
        workspace: { current_dir: "/Users/demo/project" },
        context_window: { used_percentage: 0 },
        quota: {},
      },
      defaultSettings
    );
    assert.ok(r.plain[0].endsWith("│ default"), `expected default mode, got: ${r.plain[0]}`);
    assert.ok(r.plain[1].startsWith(" project │ New chat"));
  }

  // 10. Full agent_state mapping and unknown fallback
  {
    const cases = [
      ["idle", "● READY"],
      ["working", "◉ WORK"],
      ["running", "◉ WORK"],
      ["tool_use", "▸ TOOL"],
      ["reviewing", "◈ REVIEW"],
      ["thinking", "◆ THINK"],
      ["error", "× ERR"],
      ["initializing", "○ INIT"],
      ["authenticating", "○ AUTH"],
      ["custom_state", "● CUSTOM_STATE"],
    ];
    for (const [state, expected] of cases) {
      const r = run(
        {
          terminal_width: 120,
          agent_state: state,
          model: { display_name: "Gemini 4 Neon" },
          workspace: { current_dir: "/Users/demo/project" },
          conversation_title: "State Check",
          context_window: { used_percentage: 0 },
          quota: {},
        },
        defaultSettings
      );
      assert.equal(r.widths[0], 119, `line1 width mismatch for state=${state}`);
      assert.ok(
        r.plain[0].includes(`${expected} │`),
        `expected "${expected}" for state="${state}", got: ${r.plain[0]}`
      );
    }
  }

  // 11. Context window token formatting and cache hit rate thresholds
  {
    const base = {
      terminal_width: 140,
      agent_state: "idle",
      model: { display_name: "Gemini 4 Neon" },
      workspace: { current_dir: "/Users/demo/project" },
      conversation_title: "Tokens & Cache",
      quota: {},
    };
    const r1m = run(
      {
        ...base,
        context_window: {
          used_percentage: 50,
          context_window_size: 1048576,
          current_usage: { input_tokens: 1000, cache_read_input_tokens: 0 },
        },
      },
      defaultSettings
    );
    assert.ok(r1m.plain[1].includes("524k/1M"));
    assert.ok(!r1m.plain[0].includes("cache"));

    const r200k = run(
      {
        ...base,
        context_window: {
          used_percentage: 25,
          context_window_size: 200000,
          current_usage: { input_tokens: 800, cache_read_input_tokens: 200 },
        },
      },
      defaultSettings
    );
    assert.ok(r200k.plain[1].includes("50k/200k"));
    assert.ok(r200k.raw[0].includes("\x1b[38;5;214m20%\x1b[0m"));

    const rMid = run(
      {
        ...base,
        context_window: {
          used_percentage: 10,
          context_window_size: 1000000,
          current_usage: { input_tokens: 500, cache_read_input_tokens: 500 },
        },
      },
      defaultSettings
    );
    assert.ok(rMid.raw[0].includes("\x1b[38;5;152m50%\x1b[0m"));
  }

  console.log(`PASS: all 11 test cases passed under ${path.basename(process.execPath)} (${process.version})`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
