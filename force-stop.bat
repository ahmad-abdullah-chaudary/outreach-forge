@echo off
title OutreachForge - Emergency Kill
echo.
echo [🧹] Running Heavy Cleanup...
echo.

:: Kill all related processes
taskkill /f /im node.exe /t >nul 2>&1
taskkill /f /im redis-server.exe /t >nul 2>&1
taskkill /f /im cmd.exe /fi "windowtitle eq OF-*" /t >nul 2>&1

:: Free up ports
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5555') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5173') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :6379') do taskkill /f /pid %%a >nul 2>&1

echo [OK] All Forge processes and ports cleared.
echo.
pause
