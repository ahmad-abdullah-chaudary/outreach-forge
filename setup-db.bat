@echo off
title OutReachForge - Database Setup
echo.
echo  ========================================
echo   OutReachForge - Database Setup
echo  ========================================
echo.

cd /d "%~dp0backend"

:: Check if PostgreSQL is running
echo [1] Checking PostgreSQL...
netstat -ano | findstr :5432 > nul
if %errorlevel% neq 0 (
    echo [ERROR] PostgreSQL is not running on port 5432.
    echo         Please start PostgreSQL and try again.
    pause
    exit /b 1
)
echo [OK] PostgreSQL is running.

:: Install dependencies if needed
if not exist "node_modules" (
    echo [2] Installing backend dependencies...
    call npm install
)

:: Generate Prisma Client
echo [3] Generating Prisma Client...
call npx prisma generate

:: Run migrations
echo [4] Running database migrations...
call npx prisma migrate deploy

:: Seed the database
echo [5] Seeding initial data...
call npm run seed

echo.
echo  ========================================
echo   DATABASE SETUP COMPLETE
echo  ========================================
echo.
pause
