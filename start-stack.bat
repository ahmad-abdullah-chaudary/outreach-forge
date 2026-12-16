@echo off
title OutreachForge - Master Controller v3.8
echo.
echo  ========================================
echo   OutReachForge Engine v3.8 - Stable
echo  ========================================
echo.

:: 1. Force Cleanup
echo [1] Purging stale node processes...
taskkill /f /im node.exe /t >nul 2>&1
timeout /t 1 > nul

:: 2. Redis Check with AOF Persistence
echo [2] Checking Redis Queue Status...
netstat -ano | findstr :6379 > nul
if %errorlevel% neq 0 (
    echo [INFO] Redis not detected. Attempting launch with AOF persistence...
    start "OF-Redis" /min cmd /c "redis-server %~dp0redis.conf"
    timeout /t 5 > nul
    
    :: Final Check
    netstat -ano | findstr :6379 > nul
    if %errorlevel% neq 0 (
        echo [ERROR] Redis failed to start. 
        echo         Please install the stable version from:
        echo         https://github.com/tporadowski/redis/releases
        pause
        exit /b 1
    )
)
echo [OK] Redis 5.x with AOF Persistence Active.

:: 3. Backend Tier
echo [3] Launching Core Systems...
cd /d "%~dp0backend"

start "OF-API" cmd /k "npm start"
timeout /t 1 > nul
start "OF-Email-Worker" cmd /k "npm run worker:email"
timeout /t 1 > nul
start "OF-Reply-Worker" cmd /k "npm run worker:reply"
timeout /t 1 > nul
start "OF-Cron-Monitor" cmd /k "npm run worker:cron"
timeout /t 1 > nul
start "OF-Warmup-Engine" cmd /k "npm run worker:warmup"
timeout /t 1 > nul

:: 4. Frontend Tier
echo [4] Starting Portal...
cd /d "%~dp0frontend"
start "OF-UI" cmd /k "npm run dev"

echo.
echo  ========================================
echo   STATION ONLINE - PORT 5173
echo  ========================================
echo.
pause
