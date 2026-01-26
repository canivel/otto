@echo off
:: Otto Credential Sync - Windows Launcher
:: Usage: otto-sync.bat [login|logout|status|daemon]

setlocal enabledelayedexpansion

:: Get the directory where this script is located
set "SCRIPT_DIR=%~dp0"
cd /d "%SCRIPT_DIR%"

:: Default action is interactive mode
set "ACTION=%~1"

:: Check if Node.js is installed
where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo Error: Node.js is not installed or not in PATH
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)

:: Check if dependencies are installed
if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
    if %ERRORLEVEL% neq 0 (
        echo Failed to install dependencies
        pause
        exit /b 1
    )
)

:: Run the appropriate command
if "%ACTION%"=="" (
    echo.
    echo Otto Credential Sync - Interactive Mode
    echo ========================================
    npx ts-node windows/otto-sync.ts
) else if "%ACTION%"=="login" (
    npx ts-node windows/otto-sync.ts --login
) else if "%ACTION%"=="logout" (
    npx ts-node windows/otto-sync.ts --logout
) else if "%ACTION%"=="status" (
    npx ts-node windows/otto-sync.ts --status
) else if "%ACTION%"=="daemon" (
    npx ts-node windows/otto-sync.ts --daemon
) else if "%ACTION%"=="help" (
    echo.
    echo Otto Credential Sync - Windows Client
    echo =====================================
    echo.
    echo Usage: otto-sync.bat [command]
    echo.
    echo Commands:
    echo   ^(none^)    Interactive mode - login and sync
    echo   login     Login to Otto server
    echo   logout    Logout and clear credentials
    echo   status    Show sync status
    echo   daemon    Run as background daemon
    echo   help      Show this help message
    echo.
) else (
    echo Unknown command: %ACTION%
    echo Run 'otto-sync.bat help' for usage
    exit /b 1
)

endlocal
