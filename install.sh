#!/usr/bin/env bash
set -euo pipefail

AGY_DIR="${AGY_CONFIG_DIR:-$HOME/.gemini/antigravity-cli}"
SETTINGS_FILE="$AGY_DIR/settings.json"
LINK_MODE=0
UNINSTALL_MODE=0
RAW_BASE="${AGY_STATUSLINE_RAW_BASE:-https://raw.githubusercontent.com/xinx1n/agy-cli-statusline/master}"

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    C_BOLD=$'\033[1m'
    C_DIM=$'\033[2m'
    C_CYAN=$'\033[36m'
    C_GREEN=$'\033[32m'
    C_RED=$'\033[31m'
    C_RESET=$'\033[0m'
else
    C_BOLD=""
    C_DIM=""
    C_CYAN=""
    C_GREEN=""
    C_RED=""
    C_RESET=""
fi

log_header() {
    printf "\n%sagy-cli-statusline%s  %s%s%s\n\n" "$C_BOLD" "$C_RESET" "$C_DIM" "$1" "$C_RESET"
}

log_ok() {
    printf "  %s✓%s %s%-10s%s %s\n" "$C_GREEN" "$C_RESET" "$C_BOLD" "$1" "$C_RESET" "$2"
}

log_skip() {
    printf "  %s· %-10s %s%s\n" "$C_DIM" "$1" "$2" "$C_RESET"
}

log_err() {
    printf "  %s✗%s %s%-10s%s %s\n" "$C_RED" "$C_RESET" "$C_BOLD" "Error" "$C_RESET" "$1" >&2
}

usage() {
    cat <<'EOF'
Usage: ./install.sh [options]

Options:
  --link        Symlink files from this repo into the Antigravity CLI config dir
  --uninstall   Remove installed statusline files and settings.json statusLine entry
  -h, --help    Show this help message

Environment variables:
  AGY_CONFIG_DIR           Override target directory (default: ~/.gemini/antigravity-cli)
  AGY_STATUSLINE_RAW_BASE  Base URL for remote download when piped via curl
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --link)
            LINK_MODE=1
            shift
            ;;
        --uninstall)
            UNINSTALL_MODE=1
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            log_err "Unknown option: $1"
            usage >&2
            exit 1
            ;;
    esac
done

find_runtime() {
    local name candidate
    for name in bun node; do
        if command -v "$name" >/dev/null 2>&1; then
            command -v "$name"
            return 0
        fi
        for candidate in \
            "$HOME/.bun/bin/$name" \
            "$HOME/Library/pnpm/bin/$name" \
            "$HOME/.local/share/pnpm/$name" \
            "/opt/homebrew/bin/$name" \
            "/usr/local/bin/$name"; do
            if [ -x "$candidate" ]; then
                printf '%s\n' "$candidate"
                return 0
            fi
        done
    done
    return 1
}

RUNTIME_BIN="$(find_runtime || true)"
if [ -z "$RUNTIME_BIN" ]; then
    log_err "bun or node is required to install agy-cli-statusline."
    exit 1
fi
RUNTIME_NAME="$(basename "$RUNTIME_BIN")"

SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
    SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

update_settings() {
    local mode="$1"
    local cmd_value="$2"
    "$RUNTIME_BIN" -e '
const fs = require("node:fs");
const path = require("node:path");
const [settingsPath, mode, cmdValue] = process.argv.slice(1);

let obj = {};
const exists = fs.existsSync(settingsPath);
if (exists) {
  const raw = fs.readFileSync(settingsPath, "utf8");
  if (raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch (err) {
      console.error(`failed to parse ${settingsPath}: ${err.message}`);
      console.error("refusing to overwrite a corrupt settings.json.");
      process.exit(1);
    }
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    console.error(`${settingsPath} must contain a JSON object.`);
    process.exit(1);
  }
}

if (mode === "install") {
  const cur = obj.statusLine;
  const same =
    cur &&
    typeof cur === "object" &&
    !Array.isArray(cur) &&
    Object.keys(cur).length === 3 &&
    cur.type === "command" &&
    cur.command === cmdValue &&
    cur.enabled === true;
  if (same) {
    console.log("STATUS=UNCHANGED");
    process.exit(0);
  }
  obj.statusLine = {
    type: "command",
    command: cmdValue,
    enabled: true,
  };
} else if (mode === "uninstall") {
  if (!Object.hasOwn(obj, "statusLine")) {
    console.log("STATUS=UNCHANGED");
    process.exit(0);
  }
  delete obj.statusLine;
}

fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
if (exists) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const backupPath = `${settingsPath}.agy-cli-statusline.${stamp}.bak`;
  fs.copyFileSync(settingsPath, backupPath);
  console.log(`BACKUP=${backupPath}`);
}
fs.writeFileSync(settingsPath, JSON.stringify(obj, null, 2) + "\n", "utf8");
console.log("STATUS=CHANGED");
' "$SETTINGS_FILE" "$mode" "$cmd_value"
}

run_settings_update() {
    local mode="$1"
    local cmd_value="$2"
    local out status="" backup=""
    if ! out="$(update_settings "$mode" "$cmd_value")"; then
        exit 1
    fi
    while IFS= read -r line; do
        case "$line" in
            BACKUP=*) backup="${line#BACKUP=}" ;;
            STATUS=*) status="${line#STATUS=}" ;;
        esac
    done <<< "$out"

    if [ "$status" = "CHANGED" ]; then
        if [ -n "$backup" ]; then
            log_ok "Backup" "$backup"
        fi
        if [ "$mode" = "install" ]; then
            log_ok "Settings" "updated $SETTINGS_FILE"
        else
            log_ok "Settings" "removed statusLine from $SETTINGS_FILE"
        fi
    else
        if [ "$mode" = "install" ]; then
            log_skip "Settings" "already up to date (no backup needed)"
        else
            log_skip "Settings" "no statusLine entry (unchanged)"
        fi
    fi
}

if [ "$UNINSTALL_MODE" -eq 1 ]; then
    log_header "uninstaller"
    REMOVED=0
    for f in "$AGY_DIR/statusline.mjs" "$AGY_DIR/statusline.sh"; do
        if [ -e "$f" ] || [ -L "$f" ]; then
            rm -f "$f"
            REMOVED=1
        fi
    done
    if [ "$REMOVED" -eq 1 ]; then
        log_ok "Script" "removed files from $AGY_DIR"
    else
        log_skip "Script" "nothing to remove"
    fi
    if [ -f "$SETTINGS_FILE" ]; then
        run_settings_update "uninstall" ""
    else
        log_skip "Settings" "no settings.json found"
    fi
    printf "\n  %sDone!%s agy CLI will fall back to its built-in status line.\n\n" "$C_CYAN" "$C_RESET"
    exit 0
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/statusline.mjs" ] && [ -f "$SCRIPT_DIR/statusline.sh" ]; then
    if [ "$LINK_MODE" -eq 1 ]; then
        log_header "installer (link mode)"
    else
        log_header "installer"
    fi
    log_ok "Runtime" "$RUNTIME_NAME ($RUNTIME_BIN)"
    mkdir -p "$AGY_DIR"
    if [ "$LINK_MODE" -eq 1 ]; then
        ln -sfn "$SCRIPT_DIR/statusline.mjs" "$AGY_DIR/statusline.mjs"
        ln -sfn "$SCRIPT_DIR/statusline.sh" "$AGY_DIR/statusline.sh"
        log_ok "Script" "linked $SCRIPT_DIR -> $AGY_DIR"
    else
        rm -f "$AGY_DIR/statusline.mjs" "$AGY_DIR/statusline.sh"
        cp "$SCRIPT_DIR/statusline.mjs" "$AGY_DIR/statusline.mjs"
        cp "$SCRIPT_DIR/statusline.sh" "$AGY_DIR/statusline.sh"
        log_ok "Script" "copied to $AGY_DIR"
    fi
else
    if [ "$LINK_MODE" -eq 1 ]; then
        log_err "--link requires running install.sh from a local clone."
        exit 1
    fi
    if [ -z "$RAW_BASE" ]; then
        log_err "local files not found and AGY_STATUSLINE_RAW_BASE is not set."
        exit 1
    fi
    if ! command -v curl >/dev/null 2>&1; then
        log_err "curl is required for remote installation."
        exit 1
    fi
    log_header "installer (remote)"
    log_ok "Runtime" "$RUNTIME_NAME ($RUNTIME_BIN)"
    mkdir -p "$AGY_DIR"
    curl -fsSL "$RAW_BASE/statusline.mjs" -o "$AGY_DIR/statusline.mjs"
    curl -fsSL "$RAW_BASE/statusline.sh" -o "$AGY_DIR/statusline.sh"
    log_ok "Script" "downloaded to $AGY_DIR"
fi

chmod +x "$AGY_DIR/statusline.sh"

if [ -n "${AGY_CONFIG_DIR:-}" ]; then
    CMD_VALUE="$AGY_DIR/statusline.sh"
else
    CMD_VALUE="~/.gemini/antigravity-cli/statusline.sh"
fi

run_settings_update "install" "$CMD_VALUE"
printf "\n  %sDone!%s Run %s/statusline%s or start a new turn in agy to refresh.\n\n" "$C_CYAN" "$C_RESET" "$C_BOLD" "$C_RESET"
