#!/usr/bin/env bash
set -euo pipefail

AGY_DIR="${AGY_CONFIG_DIR:-$HOME/.gemini/antigravity-cli}"
SETTINGS_FILE="$AGY_DIR/settings.json"
LINK_MODE=0
UNINSTALL_MODE=0
RAW_BASE="${AGY_STATUSLINE_RAW_BASE:-https://raw.githubusercontent.com/xinx1n/agy-cli-statusline/master}"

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
            echo "Unknown option: $1" >&2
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
    echo "Error: bun or node is required to install agy-cli-statusline." >&2
    exit 1
fi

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
if (fs.existsSync(settingsPath)) {
  const raw = fs.readFileSync(settingsPath, "utf8");
  if (raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch (err) {
      console.error(`Error: failed to parse ${settingsPath}: ${err.message}`);
      console.error("Refusing to overwrite a corrupt settings.json.");
      process.exit(1);
    }
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    console.error(`Error: ${settingsPath} must contain a JSON object.`);
    process.exit(1);
  }
}

if (mode === "install") {
  obj.statusLine = {
    type: "command",
    command: cmdValue,
    enabled: true,
  };
} else if (mode === "uninstall") {
  delete obj.statusLine;
}

fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
if (fs.existsSync(settingsPath)) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const backupPath = `${settingsPath}.agy-cli-statusline.${stamp}.bak`;
  fs.copyFileSync(settingsPath, backupPath);
  console.log(`Backed up existing settings to ${backupPath}`);
}
fs.writeFileSync(settingsPath, JSON.stringify(obj, null, 2) + "\n", "utf8");
' "$SETTINGS_FILE" "$mode" "$cmd_value"
}

if [ "$UNINSTALL_MODE" -eq 1 ]; then
    rm -f "$AGY_DIR/statusline.mjs" "$AGY_DIR/statusline.sh"
    if [ -f "$SETTINGS_FILE" ]; then
        update_settings "uninstall" ""
    fi
    echo "Uninstalled agy-cli-statusline from $AGY_DIR"
    exit 0
fi

mkdir -p "$AGY_DIR"

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/statusline.mjs" ] && [ -f "$SCRIPT_DIR/statusline.sh" ]; then
    if [ "$LINK_MODE" -eq 1 ]; then
        ln -sfn "$SCRIPT_DIR/statusline.mjs" "$AGY_DIR/statusline.mjs"
        ln -sfn "$SCRIPT_DIR/statusline.sh" "$AGY_DIR/statusline.sh"
        echo "Linked statusline files from $SCRIPT_DIR -> $AGY_DIR"
    else
        rm -f "$AGY_DIR/statusline.mjs" "$AGY_DIR/statusline.sh"
        cp "$SCRIPT_DIR/statusline.mjs" "$AGY_DIR/statusline.mjs"
        cp "$SCRIPT_DIR/statusline.sh" "$AGY_DIR/statusline.sh"
        echo "Copied statusline files to $AGY_DIR"
    fi
else
    if [ "$LINK_MODE" -eq 1 ]; then
        echo "Error: --link requires running install.sh from a local clone." >&2
        exit 1
    fi
    if [ -z "$RAW_BASE" ]; then
        echo "Error: local files not found and AGY_STATUSLINE_RAW_BASE is not set." >&2
        exit 1
    fi
    if ! command -v curl >/dev/null 2>&1; then
        echo "Error: curl is required for remote installation." >&2
        exit 1
    fi
    curl -fsSL "$RAW_BASE/statusline.mjs" -o "$AGY_DIR/statusline.mjs"
    curl -fsSL "$RAW_BASE/statusline.sh" -o "$AGY_DIR/statusline.sh"
    echo "Downloaded statusline files from $RAW_BASE -> $AGY_DIR"
fi

chmod +x "$AGY_DIR/statusline.sh"

if [ -n "${AGY_CONFIG_DIR:-}" ]; then
    CMD_VALUE="$AGY_DIR/statusline.sh"
else
    CMD_VALUE="~/.gemini/antigravity-cli/statusline.sh"
fi

update_settings "install" "$CMD_VALUE"
echo "Updated $SETTINGS_FILE (runtime: $RUNTIME_BIN)"
echo "Done! Restart or refresh agy CLI (or run /statusline) to apply."
