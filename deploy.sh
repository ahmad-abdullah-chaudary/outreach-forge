#!/bin/bash

echo "🚢 Starting Deployment for OutreachForge..."

# 1. Install dependencies
cd backend
npm install

# 2. Run Database Migrations
npx prisma db push

# 3. Build Frontend
cd ../frontend
npm install
npm run build
cd ..

# 4. Build & Start (using PM2 for process management)
if command -v pm2 &> /dev/null
then
    pm2 delete all
    pm2 start backend/server.js --name "of-api" --env production
    pm2 start backend/workers/emailWorker.js --name "of-worker-email"
    pm2 start backend/workers/replyMonitor.js --name "of-worker-reply"
    pm2 start backend/workers/cronWorker.js --name "of-worker-cron"
    echo "✅ Backend & Frontend active via PM2"
else
    echo "⚠️ PM2 not found. Starting services manually in background..."
    NODE_ENV=production node backend/server.js &
    node backend/workers/emailWorker.js &
    node backend/workers/replyMonitor.js &
    node backend/workers/cronWorker.js &
    echo "✅ Services started in background"
fi

echo "🚀 OutreachForge is now live!"
