# agy-cli-statusline

A clean, cross-platform custom status line for [Antigravity CLI (`agy`)](https://antigravity.google) on macOS, Linux, and Windows.

## Preview

```text
                                                                                                                  ● IDLE │ Orch Neon(High)→Hydrogen(Med) │ auto
 antigravity-cli │ Agy CLI Statusline Optimization                                                         ctx ▰▱▱▱▱ 29.6% │ 5h 82% ↻14:15 / 7d 7% ↻12/16 11:22
```

## Features

- **Balanced two-line HUD**:
  - **Line 1 (right-aligned)**: Agent state (`IDLE` / `THINK` / `WORK` / `CONFIRM`), active model & reasoning effort, active subagents (`✦N`), session cost (`$x.xx`, hidden when `$0`), and cycle mode (`auto` / `plan`).
  - **Line 2 (justified)**: Workspace directory, Git branch & dirty indicator `(main*)`, and dynamically sized conversation title on the left; context usage micro-bar and `5h / 7d` quota with reset timestamps on the right.
- **Full Orchestrator effort display**: Reads `orchestrator.planner` and `orchestrator.executor` from `settings.json` (plus live `model.effort`) to show the complete Planner → Executor pair (e.g. `Orch Neon(High)→Hydrogen(Med)`).
- **Absolute local reset times**: Displays `↻HH:MM` for same-day resets and `↻M/D HH:MM` for future days (uses `reset_time` with `reset_in_seconds` fallback).
- **Semantic 256-color thresholds**: Color-codes context usage (`<50%` green, `50–80%` amber, `≥80%` red) and remaining quota (`<20%` red, `<50%` amber, `≥50%` green).
- **Zero external dependencies**: [statusline.mjs](statusline.mjs) uses only Node/Bun built-ins, preferring `bun` (~17ms) with automatic fallback to `node`.
- **Responsive narrow-terminal fallback**: Progressively trims effort labels, mode, progress bar, reset times, Git branch, workspace name, and truncates long titles (including CJK wide characters) to prevent wrapping.

## Repository Layout

```text
agy-cli-statusline/
├── statusline.mjs   # Cross-platform renderer (core logic)
├── statusline.sh    # macOS / Linux wrapper (auto-detects bun / node)
├── install.sh       # macOS / Linux installer, symlink, and uninstaller
├── install.ps1      # Windows PowerShell installer and uninstaller
├── test.mjs         # Automated test suite
└── README.md
```

## Prerequisites

Install either runtime (`bun` is recommended for faster startup):

- [Bun](https://bun.sh/) (recommended)
- [Node.js](https://nodejs.org/)

On Windows, [Windows Terminal](https://github.com/microsoft/terminal) is recommended for crisp UTF-8 and 256-color symbol rendering.

## Installation & Uninstallation

### macOS / Linux

```bash
git clone https://github.com/xinx1n/agy-cli-statusline.git ~/repos/agy-cli-statusline
cd ~/repos/agy-cli-statusline

# Copy install (default)
./install.sh

# Or symlink install (edits take effect immediately)
./install.sh --link

# Uninstall (removes scripts and deletes statusLine from settings.json)
./install.sh --uninstall
```

### Windows (PowerShell 5.1 / 7+)

```powershell
git clone https://github.com/xinx1n/agy-cli-statusline.git $HOME\repos\agy-cli-statusline
cd $HOME\repos\agy-cli-statusline

# Install
.\install.ps1

# Uninstall
.\install.ps1 -Uninstall
```

### Remote One-Liner

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/xinx1n/agy-cli-statusline/master/install.sh | bash
```

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/xinx1n/agy-cli-statusline/master/install.ps1 | iex
```

## Testing

```bash
bun test.mjs
# or
node test.mjs
```

## Environment Variables

| Variable | Description |
| --- | --- |
| `AGY_CONFIG_DIR` | Override the Antigravity CLI config directory (default: `~/.gemini/antigravity-cli`). |
| `STATUSLINE_SETTINGS_PATH` | Override the `settings.json` path used to read `orchestrator` settings (useful for testing). |
| `AGY_STATUSLINE_RAW_BASE` | Optional override for the base raw URL used by remote installers (useful for forks). |
