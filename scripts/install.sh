#!/bin/bash
# install.sh — Mac/Linux setup using uv package manager
set -e

WORKSPACE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$WORKSPACE_DIR"

echo "=== MarkItDown UI — Setup ==="

# Install uv if not present
if ! command -v uv &>/dev/null; then
    echo "Installing uv package manager..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    # Load uv env to make command immediately available
    source "$HOME/.local/bin/env" 2>/dev/null || export PATH="$HOME/.local/bin:$PATH"
fi

echo "uv $(uv --version) found"

# Sync dependencies (creates .venv if needed, installs dependencies)
echo "Syncing dependencies..."
uv sync

# Download marked.min.js for offline markdown preview
echo "Downloading marked.min.js..."
mkdir -p frontend/js
if command -v curl &>/dev/null; then
    curl -fsSL -o frontend/js/marked.min.js "https://cdn.jsdelivr.net/npm/marked/marked.min.js"
elif command -v wget &>/dev/null; then
    wget -qO frontend/js/marked.min.js "https://cdn.jsdelivr.net/npm/marked/marked.min.js"
else
    echo "Warning: curl/wget not found. Download marked.min.js manually to frontend/js/"
fi

echo ""
echo "=== Setup Complete! ==="
echo "Run the app with:  ./scripts/start.sh"
