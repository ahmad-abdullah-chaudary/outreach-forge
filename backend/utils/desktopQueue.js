const { getPrisma, isDesktopMode } = require('./db');

const pausedQueues = new Set();

function getRedisConnection() {
    const IORedis = require('ioredis');
    return new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
        maxRetriesPerRequest: null,
        enableReadyCheck: false
    });
}

function createQueue(queueName) {
    if (!isDesktopMode()) {
        const { Queue } = require('bullmq');
        return new Queue(queueName, { connection: getRedisConnection() });
    }

    const prisma = getPrisma();
    return {
        async add(name, data, opts = {}) {
            const delayMs = Number(opts.delay) || 0;
            const runAt = new Date(Date.now() + delayMs);
            return prisma.desktopJob.create({
                data: {
                    queue: queueName,
                    name: String(name || 'job'),
                    data: JSON.stringify(data || {}),
                    status: 'pending',
                    attempts: 0,
                    maxAttempts: Number(opts.attempts) || 3,
                    runAt
                }
            });
        },
        async getJobCounts() {
            const [waiting, active, completed, failed, delayed] = await Promise.all([
                prisma.desktopJob.count({ where: { queue: queueName, status: 'pending', runAt: { lte: new Date() } } }),
                prisma.desktopJob.count({ where: { queue: queueName, status: 'active' } }),
                prisma.desktopJob.count({ where: { queue: queueName, status: 'completed' } }),
                prisma.desktopJob.count({ where: { queue: queueName, status: 'failed' } }),
                prisma.desktopJob.count({ where: { queue: queueName, status: 'pending', runAt: { gt: new Date() } } })
            ]);
            return { waiting, active, completed, failed, delayed };
        },
        async getJobs(types = ['waiting', 'active', 'failed', 'delayed'], start = 0, end = 50) {
            const statusMap = { waiting: 'pending', delayed: 'pending', active: 'active', failed: 'failed', completed: 'completed' };
            const statuses = [...new Set(types.map(t => statusMap[t] || t))];
            const rows = await prisma.desktopJob.findMany({
                where: { queue: queueName, status: { in: statuses } },
                orderBy: { createdAt: 'desc' },
                skip: start,
                take: Math.max(1, end - start + 1)
            });
            return rows.map(r => ({
                id: r.id,
                name: r.name,
                data: (() => { try { return JSON.parse(r.data); } catch { return {}; } })(),
                timestamp: r.createdAt.getTime(),
                failedReason: r.error || null,
                attemptsMade: r.attempts,
                getState: async () => r.status === 'pending' && r.runAt > new Date() ? 'delayed' : r.status
            }));
        },
        async pause() { pausedQueues.add(queueName); },
        async resume() { pausedQueues.delete(queueName); },
        async clean(_grace, _limit, type = 'failed') {
            const status = type === 'failed' ? 'failed' : type === 'completed' ? 'completed' : type;
            await prisma.desktopJob.deleteMany({ where: { queue: queueName, status } });
            return [];
        },
        async obliterate() {
            await prisma.desktopJob.deleteMany({ where: { queue: queueName } });
        }
    };
}

function createWorker(queueName, processorFn, opts = {}) {
    if (!isDesktopMode()) {
        const { Worker } = require('bullmq');
        return new Worker(queueName, processorFn, { connection: getRedisConnection(), ...opts });
    }

    const prisma = getPrisma();
    let busy = false;
    const intervalMs = 2000;

    const timer = setInterval(async () => {
        if (busy || pausedQueues.has(queueName)) return;
        busy = true;
        try {
            const job = await prisma.desktopJob.findFirst({
                where: { queue: queueName, status: 'pending', runAt: { lte: new Date() } },
                orderBy: { runAt: 'asc' }
            });
            if (!job) { busy = false; return; }

            await prisma.desktopJob.update({ where: { id: job.id }, data: { status: 'active' } });
            let parsedData = {};
            try { parsedData = JSON.parse(job.data); } catch { /* ignore */ }

            try {
                await processorFn({ id: job.id, name: job.name, data: parsedData });
                await prisma.desktopJob.update({ where: { id: job.id }, data: { status: 'completed', error: null } });
            } catch (err) {
                const nextAttempts = (job.attempts || 0) + 1;
                const exhausted = nextAttempts >= (job.maxAttempts || 3);
                const backoffMs = Math.pow(2, nextAttempts) * 15000;
                await prisma.desktopJob.update({
                    where: { id: job.id },
                    data: {
                        status: exhausted ? 'failed' : 'pending',
                        attempts: nextAttempts,
                        runAt: exhausted ? job.runAt : new Date(Date.now() + backoffMs),
                        error: err?.message || 'Worker error'
                    }
                });
            }
        } catch (e) {
            console.error(`[DesktopQueue:${queueName}]`, e.message);
        } finally {
            busy = false;
        }
    }, intervalMs);

    return {
        close: async () => clearInterval(timer),
        on: () => { }
    };
}

module.exports = { createQueue, createWorker, isDesktopMode };
