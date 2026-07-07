#!/bin/bash
# docker-build.sh — Simple helper script to spin up the local docker container.
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

# Create .env from template if it doesn't exist
if [ ! -f ".env" ]; then
    echo "Creating .env from .env.example..."
    cp .env.example .env
fi

echo "Building and launching container via Docker Compose..."
docker compose build
docker compose up -d

echo ""
echo "=== Setup complete! ==="
echo "MarkItDown UI is running at: http://localhost:7432"
echo "To stop container run:       docker compose down"
