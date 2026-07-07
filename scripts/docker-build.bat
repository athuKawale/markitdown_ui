@echo off
REM docker-build.bat — Simple helper to spin up local docker container on Windows.
SETLOCAL

SET SCRIPT_DIR=%~dp0
cd /d "%SCRIPT_DIR%.."

IF NOT EXIST ".env" (
    echo Creating .env from .env.example...
    copy .env.example .env
)

echo Building and launching container via Docker Compose...
docker compose build
docker compose up -d

echo.
echo === Setup complete! ===
echo MarkItDown UI is running at: http://localhost:7432
echo To stop container run:       docker compose down
ENDLOCAL
