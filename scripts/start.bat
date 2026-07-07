@echo off
REM start.bat — Windows launcher using uv
SETLOCAL

SET WORKSPACE_DIR=%~dp0..
cd /d "%WORKSPACE_DIR%"

IF NOT EXIST ".venv\" (
    echo Error: Virtual environment not found. Run scripts\install.bat first.
    exit /b 1
)

REM Read host/port from config.json
FOR /F "delims=" %%H IN ('python -c "import json; c=json.load(open('config.json')); print(c.get('host','127.0.0.1'))" 2^>nul') DO SET HOST=%%H
FOR /F "delims=" %%P IN ('python -c "import json; c=json.load(open('config.json')); print(c.get('port',7432))" 2^>nul') DO SET PORT=%%P

IF "%HOST%"=="" SET HOST=127.0.0.1
IF "%PORT%"=="" SET PORT=7432

SET URL=http://%HOST%:%PORT%

echo === MarkItDown UI ===
echo Starting server at %URL%
echo Press Ctrl+C to stop.
echo.

REM Open browser after short delay
start "" /B cmd /C "timeout /T 2 /NOBREAK >nul && start %URL%"

REM Run using uv package manager
uv run uvicorn backend.server:app --host %HOST% --port %PORT% --reload
ENDLOCAL
