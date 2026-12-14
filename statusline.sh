#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

find_bin() {
    local name="$1"
    shift
    if command -v "$name" >/dev/null 2>&1; then
        command -v "$name"
        return 0
    fi
    for candidate in "$@"; do
        if [ -x "$candidate" ]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done
    return 1
}

BUN_BIN="$(find_bin bun \
    "$HOME/.bun/bin/bun" \
    "$HOME/Library/pnpm/bin/bun" \
    "$HOME/.local/share/pnpm/bun" \
    "/opt/homebrew/bin/bun" \
    "/usr/local/bin/bun")" && exec "$BUN_BIN" "$SCRIPT_DIR/statusline.mjs"

NODE_BIN="$(find_bin node \
    "$HOME/Library/pnpm/bin/node" \
    "$HOME/.local/share/pnpm/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node")" && exec "$NODE_BIN" "$SCRIPT_DIR/statusline.mjs"

echo "statusline: bun or node required" >&2
exit 0
