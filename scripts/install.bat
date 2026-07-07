@echo off
REM install.bat — Windows setup using uv package manager
SETLOCAL

SET WORKSPACE_DIR=%~dp0..

echo === MarkItDown UI ^- Setup ===
cd /d "%WORKSPACE_DIR%"

REM Check and install uv if not present
where uv >nul 2>&1
IF ERRORLEVEL 1 (
    echo Installing uv package manager...
    powershell -ExecutionPolicy ByPass -Command "irm https://astral.sh/uv/install.ps1 | iex"
)

REM Sync dependencies
echo Syncing dependencies...
uv sync

REM Download marked.min.js
echo Downloading marked.min.js...
IF NOT EXIST "frontend\js\" mkdir frontend\js
powershell -Command "Invoke-WebRequest -Uri 'https://cdn.jsdelivr.net/npm/marked/marked.min.js' -OutFile 'frontend\js\marked.min.js'" 2>nul
IF ERRORLEVEL 1 (
    echo Warning: Could not download marked.min.js. Download it manually to frontend\js\
)

echo.
echo === Setup Complete! ===
echo Run the app with:  scripts\start.bat
ENDLOCAL
