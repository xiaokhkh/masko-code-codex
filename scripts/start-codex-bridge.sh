#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRIDGE_DIR="$ROOT_DIR/codex-bridge"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required. Install Node 18+ and retry." >&2
  exit 1
fi

if [ ! -d "$BRIDGE_DIR/node_modules" ]; then
  echo "Installing codex-bridge dependencies..."
  (cd "$BRIDGE_DIR" && npm install)
fi

echo "Starting Codex bridge..."
cd "$BRIDGE_DIR"
node watcher.js
