#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 20+ is required. Install it from https://nodejs.org/ or via: brew install node"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install
elif ! node -e "require('@tailwindcss/oxide')" >/dev/null 2>&1; then
  echo "Detected missing native binding for @tailwindcss/oxide (npm/cli#4828). Reinstalling cleanly for macOS..."
  rm -rf node_modules package-lock.json
  npm install
fi

exec npm run dev:lan
