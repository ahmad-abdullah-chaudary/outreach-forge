const IORedis = require('ioredis');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '.env') });

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
console.log(`[DEBUG] Attempting to connect to Redis at: ${redisUrl}`);

const redis = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => {
        if (times > 3) return null; // stop retrying
        return 1000;
    }
});

redis.on('connect', () => {
    console.log('✅ SUCCESS: Connected to Redis!');
    process.exit(0);
});

redis.on('error', (err) => {
    console.error('❌ ERROR: Could not connect to Redis.');
    console.error(`Reason: ${err.message}`);
    console.log('\nPossible solutions:');
    console.log('1. Ensure Redis is installed on your machine.');
    console.log('2. Ensure Redis server is running (redis-server).');
    console.log('3. If you do not have Redis, you need to install it for the queues to work.');
    process.exit(1);
});
