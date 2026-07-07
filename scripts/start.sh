#!/bin/bash
# start.sh — Mac/Linux launcher using uv
# Starts the MarkItDown UI server and opens the browser.

WORKSPACE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$WORKSPACE_DIR"

if [ ! -d ".venv" ]; then
    echo "Error: Virtual environment not found. Run ./scripts/install.sh first." >&2
    exit 1
fi

# Read host/port from config.json (fallback to defaults)
HOST=$(python3 -c "import json; c=json.load(open('config.json')); print(c.get('host','127.0.0.1'))" 2>/dev/null || echo "127.0.0.1")
PORT=$(python3 -c "import json; c=json.load(open('config.json')); print(c.get('port',7432))" 2>/dev/null || echo "7432")

URL="http://${HOST}:${PORT}"

echo "=== MarkItDown UI ==="
echo "Starting server at ${URL}"
echo "Press Ctrl+C to stop."
echo ""

# Open browser after a short delay (cross-platform)
(sleep 1.5 && \
    if command -v open &>/dev/null; then open "$URL"; \
    elif command -v xdg-open &>/dev/null; then xdg-open "$URL"; \
    fi) &

# Run using uv package manager
exec uv run uvicorn backend.server:app --host "$HOST" --port "$PORT" --reload
