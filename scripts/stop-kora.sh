#!/usr/bin/env bash
set -euo pipefail

KORA_HOME="$HOME/.kora"
PID_FILE="$KORA_HOME/kora.pid"
UID_NUM="$(id -u)"

if command -v launchctl >/dev/null 2>&1; then
  launchctl bootout "gui/$UID_NUM/com.kora.server" >/dev/null 2>&1 || true
fi

if [[ ! -f "$PID_FILE" ]]; then
  echo "No PID file found at $PID_FILE."
  exit 0
fi

PID="$(cat "$PID_FILE" | tr -d '[:space:]')"
if [[ -z "$PID" ]]; then
  rm -f "$PID_FILE"
  echo "Removed empty PID file."
  exit 0
fi

if kill -0 "$PID" 2>/dev/null; then
  echo "Stopping Kora server (PID $PID)..."
  kill "$PID" 2>/dev/null || true

  for _ in {1..15}; do
    if ! kill -0 "$PID" 2>/dev/null; then
      break
    fi
    sleep 0.2
  done

  if kill -0 "$PID" 2>/dev/null; then
    echo "Force stopping Kora server (PID $PID)..."
    kill -9 "$PID" 2>/dev/null || true
  fi
  echo "Kora server stopped."
else
  echo "Kora server (PID $PID) is not running."
fi

rm -f "$PID_FILE"
