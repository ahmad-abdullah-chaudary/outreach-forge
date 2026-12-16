const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { getPrisma, isDesktopMode } = require('./utils/db');
const { createQueue } = require('./utils/desktopQueue');
const { ensureSqliteSchema } = require('./utils/sqliteInit');
const { DateTime } = require('luxon');
const cityTimezones = require('city-timezones');
const cron = require('node-cron');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { encrypt, decrypt } = require('./security');
const { dispatchWebhook } = require('./utils/webhooks');
const { triggerSubsequencesForLead } = require('./utils/subsequences');
const { verifyEmailLocal } = require('./utils/verifier');
const { callAI } = require('./utils/aiClient');
const { enrichLeadWithAI } = require('./utils/enrichment');
const dns = require('dns').promises;
const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');

dotenv.config({ override: true });

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET && process.env.NODE_ENV === 'production') {
    console.error('[SECURITY] FATAL: JWT_SECRET environment variable is not set! Server will not start in production.');
    process.exit(1);
}
const JWT_SECRET_SAFE = JWT_SECRET || 'dev-only-secret-change-before-production-32chars';
const BCRYPT_ROUNDS = 12;


const app = express();
const prisma = getPrisma();
const PORT = process.env.PORT || 5555;

const apiRouter = express.Router();
const emailQueue = createQueue('email-send');


// Helper: Audit Logging
async function logEvent(event, details = {}) {
    try {
        await prisma.auditLog.create({
            data: {
                event,
                lead: details.lead || null,
                domain: details.domain || null,
                result: details.result || 'success',
                user: details.user || 'system',
                ip: details.ip || 'internal'
            }
        });
    } catch (e) { console.error('Audit Log Error:', e); }
}


// ── Security: CORS (restrict in production) ──────────────────────
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:5555').split(',');
app.use(cors({
    origin: (origin, cb) => {
        if (!origin || allowedOrigins.some(o => origin.startsWith(o.trim()))) return cb(null, true);
        cb(new Error('CORS policy: Origin not allowed'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
}));

// ── Security: Harden HTTP headers ────────────────────────────────
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    next();
});

app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
    console.log(`[API ${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
});

// ── Security: Brute-force rate limiter for auth ───────────────────
const loginAttempts = new Map(); // ip -> { count, firstAttempt }
const AUTH_MAX_ATTEMPTS = 10;
const AUTH_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function authRateLimiter(req, res, next) {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = loginAttempts.get(ip);
    if (!entry || (now - entry.firstAttempt > AUTH_WINDOW_MS)) {
        entry = { count: 0, firstAttempt: now };
    }
    entry.count++;
    loginAttempts.set(ip, entry);
    if (entry.count > AUTH_MAX_ATTEMPTS) {
        const retryAfter = Math.ceil((entry.firstAttempt + AUTH_WINDOW_MS - now) / 1000);
        res.setHeader('Retry-After', retryAfter);
        return res.status(429).json({ error: `Too many login attempts. Try again in ${Math.ceil(retryAfter / 60)} minutes.` });
    }
    next();
}

// ── Security: JWT Authentication Middleware ───────────────────────
function requireAuth(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    const token = authHeader.slice(7);
    try {
        const decoded = jwt.verify(token, JWT_SECRET_SAFE, { algorithms: ['HS256'] });
        req.user = decoded;
        next();
    } catch (e) {
        if (e.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Session expired. Please log in again.' });
        }
        return res.status(401).json({ error: 'Invalid or tampered token. Access denied.' });
    }
}


// ── Security: Role-Based Access Control (RBAC) Middleware ────────
// Usage: requireRole('admin') or requireRole('admin', 'campaign_manager')
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: 'Not authenticated.' });
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                error: `Access denied. This action requires one of these roles: [${allowedRoles.join(', ')}]. Your role: ${req.user.role}.`
            });
        }
        next();
    };
}

// Role hierarchy: admin > campaign_manager > viewer
const ROLES = { admin: 3, campaign_manager: 2, viewer: 1 };
function requireMinRole(minRole) {
    return (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: 'Not authenticated.' });
        // Single-user bypass: Admin always has access
        if (req.user.role === 'admin') return next();

        if ((ROLES[req.user.role] || 0) < (ROLES[minRole] || 99)) {
            return res.status(403).json({
                error: `Access denied. Your role '${req.user.role}' does not have permission for this action.`
            });
        }
        next();
    };
}



// Atomic Purge RPC
app.all('/api/audit-log/purge', async (req, res) => {
    console.log(`[FORGE-PURGE] Request Received: ${req.method} ${req.url}`);
    try {
        await prisma.auditLog.deleteMany({});
        await logEvent('AUDIT_PURGE', { result: 'Infrastructure-wide logs cleared', user: 'admin' });
        res.json({ success: true, message: 'Forge audit trail purged cleanly.' });
    } catch (e) {
        console.error('Purge Failed:', e);
        res.status(500).json({ error: e.message });
    }
});

// First-Time Setup Status & Initial Admin Creation (only allowed when 0 users exist)
app.get('/api/auth/setup-status', async (req, res) => {
    try {
        const count = await prisma.user.count();
        res.json({ needsSetup: count === 0 });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/auth/setup', authRateLimiter, async (req, res) => {
    try {
        const count = await prisma.user.count();
        if (count > 0) {
            return res.status(403).json({ error: 'Initial setup has already been completed. Please sign in.' });
        }
        const { name, email, password } = req.body || {};
        if (!name || !email || !password || typeof password !== 'string' || password.length < 8) {
            return res.status(400).json({ error: 'Name, valid email, and password (min 8 chars) are required.' });
        }
        const hashed = await bcrypt.hash(password, BCRYPT_ROUNDS);
        const user = await prisma.user.create({
            data: {
                name: String(name).trim(),
                email: String(email).toLowerCase().trim(),
                password: hashed,
                role: 'admin',
                active: true
            }
        });
        const token = jwt.sign(
            { id: user.id, email: user.email, role: user.role },
            JWT_SECRET_SAFE,
            { algorithm: 'HS256', expiresIn: '24h', issuer: 'outreachforge-api' }
        );
        const { password: _pw, ...safeUser } = user;
        await logEvent('INITIAL_ADMIN_SETUP', { lead: user.email, result: 'First-time admin configured', ip: req.ip });
        res.json({ token, user: safeUser });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Auth Handshake — bcrypt + signed JWT
app.post('/api/auth/login', authRateLimiter, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'Email and password are required.' });
    }
    try {
        const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
        // Always run bcrypt compare (even on miss) to prevent timing attacks
        const passwordMatch = user
            ? await bcrypt.compare(password, user.password)
            : await bcrypt.compare(password, '$2b$12$invalidhashpaddingtopreventimingtiming');

        if (!passwordMatch || !user || !user.active) {
            await logEvent('AUTH_FAIL', { lead: email, result: 'Invalid credentials or inactive account', ip: req.ip });
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        // Clear rate limit on success
        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
        loginAttempts.delete(ip);

        const token = jwt.sign(
            { id: user.id, email: user.email, role: user.role },
            JWT_SECRET_SAFE,
            { algorithm: 'HS256', expiresIn: '24h', issuer: 'outreachforge-api' }
        );

        const { password: _pw, ...safeUser } = user;
        await logEvent('AUTH_SUCCESS', { lead: user.email, result: 'Login successful', ip: req.ip });
        res.json({ token, user: safeUser });
    } catch (e) {
        console.error('[Auth Error]', e);
        res.status(500).json({ error: 'Authentication service error.' });
    }
});

// Change Password endpoint
app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 12) {
        return res.status(400).json({ error: 'New password must be at least 12 characters.' });
    }
    try {
        const user = await prisma.user.findUnique({ where: { id: req.user.id } });
        const match = await bcrypt.compare(currentPassword, user.password);
        if (!match) return res.status(401).json({ error: 'Current password is incorrect.' });
        const hashed = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
        await prisma.user.update({ where: { id: req.user.id }, data: { password: hashed } });
        await logEvent('PASSWORD_CHANGED', { lead: user.email, result: 'Password updated via UI', ip: req.ip });
        res.json({ success: true, message: 'Password updated successfully.' });
    } catch (e) { res.status(500).json({ error: e.message }); }
});


const APP_VERSION = '1.0.0';
const GITHUB_REPO = 'ahmad-abdullah-chaudary/outreach-forge';

function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

app.get('/api/public/update-check', async (req, res) => {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const r = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
            signal: controller.signal,
            headers: { 'User-Agent': 'OutReachForge-Updater/1.0', Accept: 'application/vnd.github+json' }
        });
        clearTimeout(timer);
        if (!r.ok) {
            return res.json({ currentVersion: APP_VERSION, latestVersion: APP_VERSION, updateAvailable: false, releaseUrl: `https://github.com/${GITHUB_REPO}/releases` });
        }
        const rel = await r.json();
        const latest = String(rel.tag_name || APP_VERSION).replace(/^v/i, '');
        const updateAvailable = compareSemver(latest, APP_VERSION) > 0;
        res.json({
            currentVersion: APP_VERSION,
            latestVersion: latest,
            updateAvailable,
            releaseName: rel.name || `v${latest}`,
            releaseUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases`
        });
    } catch {
        res.json({ currentVersion: APP_VERSION, latestVersion: APP_VERSION, updateAvailable: false, releaseUrl: `https://github.com/${GITHUB_REPO}/releases` });
    }
});

// Master Heartbeat & Routing Diagnostic
app.get('/api/ping-v7', (req, res) => {
    console.log('[DEBUG-HEARTBEAT] Ping-v7 Hit');
    res.json({
        status: 'running-v7-activated',
        engine: 'High-Volume-Forge-v2',
        ts: new Date().toISOString(),
        uptime: process.uptime()
    });
});

// Mount Central API Router for all other logic
// ALL routes below are protected by JWT authentication
// For single-user mode, we simplify access checks to always allow the admin
app.use('/api', requireAuth, (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        // Force bypass role checks for the master admin
        req.user.isMaster = true;
    }
    next();
}, apiRouter);

// Secondary Fallbacks
apiRouter.delete('/audit-log', async (req, res) => {
    try {
        await prisma.auditLog.deleteMany({});
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Campaign Controls — campaign_manager+
apiRouter.post('/campaigns/:id/start', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const campaign = await prisma.campaign.findUnique({
            where: { id: req.params.id },
            include: { sequence: { include: { steps: true } } }
        });
        
        if (!campaign) {
            return res.status(404).json({ error: 'Campaign not found.' });
        }
        
        // Verify campaign has inboxes
        if (!campaign.inbox_pool || campaign.inbox_pool.length === 0) {
            return res.status(400).json({ error: 'Campaign must have at least one inbox assigned.' });
        }
        
        // Verify inboxes are active
        const activeInboxes = await prisma.inbox.count({
            where: { id: { in: campaign.inbox_pool }, status: 'active' }
        });
        
        if (activeInboxes === 0) {
            return res.status(400).json({ error: 'No active inboxes available. Please add and verify inboxes first.' });
        }
        
        // Verify sequence has steps
        if (!campaign.sequence.steps || campaign.sequence.steps.length === 0) {
            return res.status(400).json({ error: 'Sequence must have at least one step.' });
        }
        
        // Find leads for this campaign that haven't been sent yet
        const leads = await prisma.lead.findMany({
            where: {
                campaignId: campaign.id,
                status: 'pending',
                suppressed: false
            }
        });
        
        if (leads.length === 0) {
            return res.status(400).json({ error: 'No pending leads available. Import leads first.' });
        }
        
        await prisma.campaign.update({
            where: { id: req.params.id },
            data: { status: 'active', startedAt: new Date() }
        });

        // Find the first step of the sequence
        const firstStep = campaign.sequence.steps.sort((a, b) => a.step - b.step)[0];
        const inboxes = campaign.inbox_pool;

        const dbSettings = await prisma.setting.findUnique({ where: { key: 'global_settings' } });
        const settings = dbSettings?.value ? JSON.parse(dbSettings.value) : { inter_email_delay_min: 30, inter_email_delay_max: 120 };
        const minDelay = parseInt(settings.inter_email_delay_min || 30);
        const maxDelay = parseInt(settings.inter_email_delay_max || 120);

        let totalEnqueued = 0;
        let cumulativeDelay = 0; // Starts instantly, then staggers
        for (let i = 0; i < leads.length; i++) {
            const lead = leads[i];
            const inboxId = inboxes[i % inboxes.length];

            cumulativeDelay += (Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay) * 1000;

            await emailQueue.add(`send-${lead.id}`, {
                leadId: lead.id,
                inboxId: inboxId,
                stepId: firstStep.id,
                campaignId: campaign.id
            }, {
                delay: i === 0 ? 0 : cumulativeDelay, // First email instant, subsequent staggered
                attempts: 3,
                backoff: { type: 'exponential', delay: 10000 }
            });

            // Mark as "QUEUED" to prevent cron double-dipping
            await prisma.lead.update({
                where: { id: lead.id },
                data: { status: 'queued' }
            });
            totalEnqueued++;
        }

        res.json({
            success: true,
            enqueued: totalEnqueued,
            strategy: 'Instant Direct Dispatch',
            message: 'Campaign sequence started. Emails are queued for instant one-by-one transmission.'
        });
    } catch (e) {
        console.error('[Campaign Start Error]', e);
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/campaigns/:id/pause', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const campaign = await prisma.campaign.update({
            where: { id: req.params.id },
            data: { status: 'paused' }
        });
        await logEvent('CAMPAIGN_PAUSED', { result: `Campaign "${campaign.name}" paused`, user: req.user?.email || 'admin' });
        dispatchWebhook('campaign.paused', { campaignId: campaign.id, name: campaign.name });
        res.json({ success: true, campaign });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/campaigns/:id/resume', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const campaign = await prisma.campaign.update({
            where: { id: req.params.id },
            data: { status: 'active' }
        });
        await logEvent('CAMPAIGN_RESUMED', { result: `Campaign "${campaign.name}" resumed`, user: req.user?.email || 'admin' });
        dispatchWebhook('campaign.started', { campaignId: campaign.id, name: campaign.name });
        res.json({ success: true, campaign });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.get('/queue/stats', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const waiting = await emailQueue.getWaitingCount();
        const active = await emailQueue.getActiveCount();
        const completed = await emailQueue.getCompletedCount();
        const failed = await emailQueue.getFailedCount();
        const paused = await emailQueue.getPausedCount();
        res.json({ waiting, active, completed, failed, paused });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/queue/pause', requireRole('admin'), async (req, res) => {
    try {
        const { queue } = req.body;
        if (queue === 'email_send') await emailQueue.pause();
        await logEvent('QUEUE_PAUSED', { result: `Queue: ${queue}`, user: 'admin' });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/queue/resume', requireRole('admin'), async (req, res) => {
    try {
        const { queue } = req.body;
        if (queue === 'email_send') await emailQueue.resume();
        await logEvent('QUEUE_RESUMED', { result: `Queue: ${queue}`, user: 'admin' });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/queue/clear-failed', requireRole('admin'), async (req, res) => {
    try {
        const { queue } = req.body;
        if (queue === 'email_send') await emailQueue.clean(0, 0, 'failed');
        await logEvent('QUEUE_CLEARED_FAILED', { result: `Queue: ${queue}`, user: 'admin' });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.get('/analytics/overview', async (req, res) => {
    try {
        const stats = await prisma.campaign.aggregate({
            _sum: {
                sent: true,
                replied: true,
                bounced: true,
                unsubscribed: true
            }
        });

        const auditLogs = await prisma.auditLog.findMany({
            where: {
                ts: { gte: new Date(new Date().setDate(new Date().getDate() - 7)) }
            }
        });

        const days = Array.from({ length: 7 }, (_, i) => {
            const d = new Date();
            d.setDate(d.getDate() - (6 - i));
            return d.toISOString().split('T')[0];
        });

        const trends = days.map(day => {
            const dayLogs = auditLogs.filter(log => log.ts.toISOString().startsWith(day));
            return {
                date: day,
                sent: dayLogs.filter(log => log.event === 'SEND').length,
                replied: dayLogs.filter(log => log.event === 'REPLY_DETECTED' || log.event === 'REPLY').length
            };
        });

        res.json({
            totals: stats._sum,
            trends
        });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.get('/deliverability/health', async (req, res) => {
    try {
        const domains = await prisma.domain.findMany({
            include: { inboxes: true }
        });

        // Return domain status + health scores
        const health = domains.map(d => ({
            id: d.id,
            domain: d.domain_name,
            score: d.reputation_score,
            status: d.status,
            config: {
                spf: d.spf_verified,
                dkim: d.dkim_verified,
                dmarc: d.dmarc_verified
            }
        }));

        res.json(health);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Aggregate everything for initial frontend state sync
// ══════════════════════════════════════════════════════════════
// PRIVACY-SHIELD TRACKING ENGINE
// ══════════════════════════════════════════════════════════════

// Ghost Tracking Middleware: Identifies CNAME domains
app.use(async (req, res, next) => {
    const host = req.headers.host;
    if (host && !['localhost', '127.0.0.1'].some(h => host.includes(h))) {
        try {
            const domainRecord = await prisma.domain.findFirst({
                where: { tracking_domain: host, tracking_verified: true }
            });
            if (domainRecord) {
                req.isGhostDomain = true;
                req.ghostDomainId = domainRecord.id;
            }
        } catch (e) { /* silent fail */ }
    }
    next();
});

// Common tracking logic
async function recordEngagement(leadId, type, details) {
    try {
        const lead = await prisma.lead.findUnique({ where: { id: leadId }, include: { campaign: true } });
        if (lead) {
            const isClick = type === 'click';
            const updates = [
                prisma.lead.update({
                    where: { id: lead.id },
                    data: isClick ? { clicks_count: { increment: 1 } } : { opens_count: { increment: 1 } }
                }),
                prisma.auditLog.create({
                    data: {
                        event: isClick ? 'LINK_CLICKED' : 'EMAIL_OPENED',
                        lead: lead.email,
                        result: details || 'success',
                        user: 'system'
                    }
                })
            ];
            if (lead.campaignId) {
                updates.push(prisma.campaign.update({
                    where: { id: lead.campaignId },
                    data: isClick ? { clicks: { increment: 1 } } : { opens: { increment: 1 } }
                }));
            }
            await prisma.$transaction(updates);
            dispatchWebhook(isClick ? 'link.clicked' : 'email.opened', {
                leadId: lead.id,
                email: lead.email,
                campaignId: lead.campaignId,
                details: details || null
            });
        }
    } catch (e) { console.error('[Engagement Error]', e); }
}

// Public Unsubscribe Endpoints (CAN-SPAM / GDPR / RFC 8058 One-Click)
app.get('/api/public/unsubscribe/:leadId', async (req, res) => {
    try {
        const lead = await prisma.lead.findUnique({ where: { id: req.params.leadId } });
        if (!lead) return res.status(404).json({ error: 'Lead not found' });
        const [local, domain] = lead.email.split('@');
        const masked = `${local.slice(0, 2)}***@${domain}`;
        res.json({ email: masked, unsubscribed: lead.suppressed });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post(['/api/public/unsubscribe/:leadId', '/unsubscribe/:leadId'], async (req, res) => {
    try {
        const lead = await prisma.lead.findUnique({ where: { id: req.params.leadId } });
        if (!lead) return res.status(404).json({ error: 'Lead not found' });
        if (!lead.suppressed) {
            const ops = [
                prisma.lead.update({
                    where: { id: lead.id },
                    data: { suppressed: true, suppression_reason: 'unsubscribe_link', status: 'unsubscribed' }
                }),
                prisma.auditLog.create({
                    data: {
                        event: 'UNSUBSCRIBE',
                        lead: lead.email,
                        result: 'Unsubscribed via one-click/landing page',
                        user: 'lead'
                    }
                })
            ];
            if (lead.campaignId) {
                ops.push(prisma.campaign.update({
                    where: { id: lead.campaignId },
                    data: { unsubscribed: { increment: 1 } }
                }));
            }
            await prisma.$transaction(ops);
            dispatchWebhook('lead.opt_out', { leadId: lead.id, email: lead.email, campaignId: lead.campaignId, reason: 'unsubscribe_link' });
        }
        res.json({ success: true, message: 'You have been unsubscribed.' });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 1. Ghost Pixel (Short Path) & Standard Pixel
app.get(['/p/:leadId.png', '/trk/opn/:leadId.png'], async (req, res) => {
    // If using short path, verify it's a ghost domain
    if (req.path.startsWith('/p/') && !req.isGhostDomain) return res.status(404).send('Not Found');

    await recordEngagement(req.params.leadId, 'open');
    const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': pixel.length, 'Cache-Control': 'no-cache' }).end(pixel);
});

// 2. Ghost Link (Short Path) & Standard Link
app.get(['/l/:shortId', '/trk/clk/:shortId', '/l/:leadId/:encodedUrl', '/trk/clk/:leadId/:encodedUrl'], async (req, res) => {
    const { shortId, leadId, encodedUrl } = req.params;

    // Ghost Mode enforcement
    if (req.path.startsWith('/l/') && !req.isGhostDomain) return res.status(404).send('Not Found');

    let target = null;
    let finalLeadId = leadId;

    try {
        if (shortId && !encodedUrl) {
            // New Ghost Mode: Lookup in DB
            const link = await prisma.link.findUnique({ where: { id: shortId } });
            if (link) {
                target = link.url;
                finalLeadId = link.leadId;
                await prisma.link.update({ where: { id: shortId }, data: { clicks: { increment: 1 } } });
            }
        } else if (encodedUrl) {
            // Legacy / Standard Mode: Decode
            target = Buffer.from(encodedUrl, 'base64').toString();
        }

        if (target && finalLeadId) {
            await recordEngagement(finalLeadId, 'click', `Target: ${target}`);
            return res.redirect(target);
        }
    } catch (e) {
        console.error('[Click Error]', e);
    }

    res.status(404).send('Link expired or invalid');
});


apiRouter.get('/state', async (req, res) => {
    try {
        const wsHeader = req.headers['x-workspace-id'];
        const wsFilter = wsHeader && wsHeader !== 'default' ? { workspaceId: wsHeader } : {};

        const [rawUsers, rawCampaigns, sequences, domains, inboxes, leads, webhooks, apiKeys, auditLog, dbSettings, sentimentLogs, links, workspaces, aiQueueCount] = await Promise.all([
            prisma.user.findMany(),
            prisma.campaign.findMany({ where: wsFilter, include: { _count: { select: { leads: true } } } }),
            prisma.sequence.findMany({ where: wsFilter, include: { steps: true } }),
            prisma.domain.findMany({ where: wsFilter, include: { inboxes: true } }),
            prisma.inbox.findMany({ where: wsFilter }),
            prisma.lead.findMany({ where: wsFilter }),
            prisma.webhook.findMany({ where: wsFilter }),
            prisma.apiKey.findMany(),
            prisma.auditLog.findMany({ orderBy: { ts: 'desc' }, take: 200 }),
            prisma.setting.findUnique({ where: { key: 'global_settings' } }),
            prisma.sentimentLog.findMany({ orderBy: { ts: 'desc' }, take: 100 }),
            prisma.link.findMany(),
            prisma.workspace.findMany({ orderBy: { createdAt: 'asc' } }),
            prisma.aiDraft.count({ where: { status: 'pending' } })
        ]).catch(err => {
            console.error('[/state] Prisma query error:', err.message);
            throw err;
        });


        const campaigns = rawCampaigns.map(c => ({
            ...c, leads: c._count.leads
        }));

        // Calculate real time trends and 7-day volume from AuditLog table
        const now = new Date();
        let weekSends = Array(7).fill(0);
        let weekReplies = Array(7).fill(0);
        let weekBounces = Array(7).fill(0);
        const weekLabels = Array(7).fill('');

        for (let i = 0; i < 7; i++) {
            const d = new Date(now);
            d.setDate(now.getDate() - (6 - i));
            weekLabels[i] = d.toLocaleDateString('en-US', { weekday: 'short' });

            const startOfDay = new Date(d.setHours(0, 0, 0, 0));
            const endOfDay = new Date(d.setHours(23, 59, 59, 999));

            weekSends[i] = auditLog.filter(log => log.event.includes('SEND') && new Date(log.ts) >= startOfDay && new Date(log.ts) <= endOfDay).length;
            weekReplies[i] = auditLog.filter(log => log.event.includes('REPLY') && new Date(log.ts) >= startOfDay && new Date(log.ts) <= endOfDay).length;
            weekBounces[i] = auditLog.filter(log => log.event.includes('BOUNCE') && new Date(log.ts) >= startOfDay && new Date(log.ts) <= endOfDay).length;
        }

        const calcTrend = (today, yesterday) => yesterday > 0 ? parseFloat(((today - yesterday) / yesterday * 100).toFixed(1)) : (today > 0 ? 100 : 0);

        const volumeTrend = calcTrend(weekSends[6], weekSends[5]);
        const responseTrend = calcTrend(weekReplies[6], weekReplies[5]);
        const bounceTrend = calcTrend(weekBounces[6], weekBounces[5]);

        const weekData = weekSends; // Legacy array bind for frontend charts

        const defaultSettings = {
            app_url: 'http://localhost:5173',
            queue_concurrency: 5,
            log_level: 'info',
            session_timeout: 24,
            rate_limit_auth: 100,
            rate_limit_unauth: 10,
            inter_email_delay_min: 30,
            inter_email_delay_max: 120,
            imap_poll_interval: 60,
            warmup_pool_min: 20,
            smtp_backoff: [1, 5, 15, 60],
            physical_address: '123 Outreach Forge HQ',
            unsubscribe_page_url: 'http://localhost:5173/unsubscribe',
            tracking_pixel: false,
            data_retention_days: 365,
            twofa_required: false,
            warmup_internal_only: true,
            dpa_signed: false,
            dismissed_checklist: [],
        };

        const metrics = {
            weekData,
            weekLabels,
            trends: { volume: volumeTrend, response: responseTrend, bounce: bounceTrend }
        };

        // Strip password hashes — never send them to the frontend
        const users = rawUsers.map(({ password: _pw, ...u }) => u);

        // Return the ACTUAL authenticated user from the JWT, not always users[0]
        const currentUser = users.find(u => u.id === req.user.id) || users[0];

        res.json({
            user: currentUser,
            users,
            campaigns,
            sequences,
            domains,
            inboxes,
            leads,
            webhooks,
            apiKeys,
            workspaces,
            aiQueueCount,
            auditLog,
            metrics,
            sentimentLogs,
            links,
            settings: dbSettings?.value ? JSON.parse(dbSettings.value) : defaultSettings
        });

    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ══════════════════════════════════════════════════════════════
// SETTINGS
// ══════════════════════════════════════════════════════════════
apiRouter.post('/settings', requireRole('admin'), async (req, res) => {
    try {
        const payload = req.body;

        await prisma.setting.upsert({
            where: { key: 'global_settings' },
            create: { key: 'global_settings', value: JSON.stringify(payload) },
            update: { value: JSON.stringify(payload) }
        });

        await logEvent('SETTINGS_UPDATE', { result: 'Platform configurations synchronized', user: req.user.email });
        res.json({ success: true });
    } catch (e) {
        console.error('[API Settings Update Error]', e);
        res.status(500).json({ error: e.message });
    }
});

// Campaigns — campaign_manager+ for writes
apiRouter.post('/campaigns', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { name, sequenceId, inbox_pool, domain_pool } = req.body;
        
        // Validate required fields
        if (!name || !sequenceId) {
            return res.status(400).json({ error: 'Campaign name and sequence are required.' });
        }
        
        // Verify sequence exists
        const sequence = await prisma.sequence.findUnique({ where: { id: sequenceId } });
        if (!sequence) {
            return res.status(400).json({ error: 'Sequence not found.' });
        }
        
        // Verify at least one inbox is selected
        if (!inbox_pool || inbox_pool.length === 0) {
            return res.status(400).json({ error: 'At least one inbox must be selected.' });
        }
        
        // Verify inboxes exist and are active
        const inboxes = await prisma.inbox.findMany({ 
            where: { id: { in: inbox_pool }, status: 'active' } 
        });
        if (inboxes.length === 0) {
            return res.status(400).json({ error: 'No active inboxes available. Please add and verify inboxes first.' });
        }
        
        const wsId = req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? req.headers['x-workspace-id'] : null;
        const campaign = await prisma.campaign.create({ data: { ...req.body, ...(wsId ? { workspaceId: wsId } : {}) } });
        await logEvent('CAMPAIGN_CREATE', { domain: campaign.name, result: 'draft initialized' });
        res.json(campaign);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/campaigns/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const campaign = await prisma.campaign.findUnique({ where: { id: req.params.id } });
        await prisma.campaign.delete({ where: { id: req.params.id } });
        if (campaign) await logEvent('CAMPAIGN_DELETE', { domain: campaign.name, result: 'retired' });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/campaigns/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });

        let shouldResetLeads = false;
        // Intelligent Reset: If shifting to a new Sequence, bring Campaign back to draft
        if (req.body.sequenceId && existing && existing.sequenceId !== req.body.sequenceId) {
            req.body.status = 'draft';
            shouldResetLeads = true;
        }

        const campaign = await prisma.campaign.update({
            where: { id: req.params.id },
            data: req.body
        });

        if (shouldResetLeads) {
            // Reset all non-suppressed/non-bounced leads to be eligible for the new sequence
            await prisma.lead.updateMany({
                where: {
                    campaignId: campaign.id,
                    suppressed: false,
                    status: { notIn: ['bounced', 'unsubscribed', 'opted_out'] }
                },
                data: { status: 'pending', sequence_step: 0 }
            });
            await logEvent('CAMPAIGN_SEQUENCE_CHANGED', { domain: campaign.name, result: 'leads reset to pending for new sequence' });
        } else {
            await logEvent('CAMPAIGN_UPDATE', { domain: campaign.name, result: 'parameters modified' });
        }

        res.json(campaign);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Leads — campaign_manager+ for writes
apiRouter.post('/leads', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { email, first_name } = req.body;
        
        // Validate required fields
        if (!email || !first_name) {
            return res.status(400).json({ error: 'Email and first name are required.' });
        }
        
        // Validate email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ error: 'Invalid email format.' });
        }
        
        const wsId = req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? req.headers['x-workspace-id'] : null;
        const lead = await prisma.lead.create({ data: { ...req.body, ...(wsId ? { workspaceId: wsId } : {}) } });
        await logEvent('LEAD_ADD', { lead: lead.email, result: 'added' });
        res.json(lead);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/leads/import', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        // Validate and filter leads
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const validLeads = [];
        const invalidEmails = [];
        
        for (const lead of req.body) {
            if (lead.email && emailRegex.test(lead.email)) {
                validLeads.push({
                    first_name: lead.first_name || '',
                    last_name: lead.last_name || null,
                    email: lead.email.toLowerCase().trim(),
                    company: lead.company || null,
                    website: lead.website || null,
                    city: lead.city || null,
                    industry: lead.industry || null,
                    campaignId: lead.campaignId || null,
                    ...(req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? { workspaceId: req.headers['x-workspace-id'] } : {}),
                    status: 'pending',
                    sequence_step: 0,
                    suppressed: false
                });
            } else {
                invalidEmails.push(lead.email);
            }
        }
        
        if (validLeads.length === 0) {
            return res.status(400).json({ error: 'No valid leads to import. All emails were invalid.' });
        }
        
        const result = await prisma.lead.createMany({ 
            data: validLeads, 
            skipDuplicates: true 
        });
        
        const msg = `imported ${result.count} leads`;
        await logEvent('LEAD_IMPORT', { result: invalidEmails.length > 0 ? `${msg}, ${invalidEmails.length} rejected` : msg });
        
        res.json({ 
            count: result.count, 
            rejected: invalidEmails.length,
            rejectedEmails: invalidEmails 
        });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/leads/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const existing = await prisma.lead.findUnique({ where: { id: req.params.id } });

        // Intelligent Reset: If lead is shifted to a new campaign, reset its readiness state
        if (req.body.campaignId && existing && existing.campaignId !== req.body.campaignId) {
            req.body.status = 'pending';
            req.body.sequence_step = 0;
            req.body.last_contacted = null; // Reset contact memory
        }

        const lead = await prisma.lead.update({ where: { id: req.params.id }, data: req.body });
        res.json(lead);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/leads/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        await prisma.lead.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/leads/batch-delete', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { ids } = req.body;
        if (!ids || !Array.isArray(ids)) {
            return res.status(400).json({ error: 'IDs must be an array' });
        }
        const result = await prisma.lead.deleteMany({
            where: { id: { in: ids } }
        });
        await logEvent('LEAD_BATCH_DELETE', { result: `deleted ${result.count} leads` });
        res.json({ success: true, count: result.count });
    } catch (e) {
        console.error('[API Batch Delete Error]', e);
        res.status(500).json({ error: e.message });
    }
});

// Sequences — campaign_manager+ for writes
apiRouter.post('/sequences', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { name, steps } = req.body;
        const wsId = req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? req.headers['x-workspace-id'] : null;
        const sequence = await prisma.sequence.create({
            data: {
                name,
                ...(wsId ? { workspaceId: wsId } : {}),
                steps: { create: steps }
            },
            include: { steps: true }
        });
        res.json(sequence);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/sequences/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { name, steps } = req.body;

        // Clean steps: Remove relational the PK/FK fields that Prisma 
        // nested create doesn't like or that might be stale
        const cleanedSteps = steps ? steps.map(s => {
            const { id, sequenceId, createdAt, updatedAt, ...rest } = s;
            return rest;
        }) : undefined;

        if (steps) {
            await prisma.sequenceStep.deleteMany({ where: { sequenceId: req.params.id } });
        }

        const sequence = await prisma.sequence.update({
            where: { id: req.params.id },
            data: {
                name,
                steps: cleanedSteps ? { create: cleanedSteps } : undefined
            },
            include: { steps: true, campaigns: true }
        });

        // 🧠 INTELLIGENT RESET: If the steps were re-authored, any operational campaign using this sequence 
        // needs to be paused and brought back to the drafting board to assimilate the new structure
        if (steps && sequence.campaigns.length > 0) {
            const campaignIds = sequence.campaigns.map(c => c.id);

            await prisma.campaign.updateMany({
                where: { id: { in: campaignIds } },
                data: { status: 'draft' }
            });

            await prisma.lead.updateMany({
                where: {
                    campaignId: { in: campaignIds },
                    suppressed: false,
                    status: { notIn: ['bounced', 'unsubscribed', 'opted_out'] }
                },
                data: { status: 'pending', sequence_step: 0 }
            });

            await logEvent('CAMPAIGN_SEQUENCE_CHANGED', { domain: sequence.name, result: `reset ${campaignIds.length} connected campaigns to draft` });
        }

        res.json(sequence);
    } catch (e) {
        console.error('[API Sequence Update Error]', e);
        res.status(500).json({ error: e.message });
    }
});

apiRouter.delete('/sequences/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        await prisma.sequence.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// 🌐 REAL-TIME DNS VERIFICATION ENGINE
apiRouter.post('/domains/:id/verify-dns', requireRole('admin'), async (req, res) => {
    try {
        const domain = await prisma.domain.findUnique({ where: { id: req.params.id } });
        if (!domain) return res.status(404).json({ error: 'Domain not found' });

        const results = { spf: false, dkim: false, dmarc: false };
        const domainName = domain.domain_name;

        // 1. Verify SPF
        try {
            const txtRecords = await dns.resolveTxt(domainName);
            results.spf = txtRecords.flat().some(r => r.includes('v=spf1'));
        } catch (e) { results.spf = false; }

        // 2. Verify DMARC
        try {
            const dmarcRecords = await dns.resolveTxt(`_dmarc.${domainName}`);
            results.dmarc = dmarcRecords.flat().some(r => r.includes('v=DMARC1'));
        } catch (e) { results.dmarc = false; }

        // 3. Verify DKIM (Check common selectors)
        const dkimSelectors = ['google', 'default', 'mandrill', 'mail', 'k1', 'hostingermail-a'];
        for (const selector of dkimSelectors) {
            try {
                const dkim = await dns.resolveTxt(`${selector}._domainkey.${domainName}`);
                if (dkim.flat().some(r => r.includes('v=DKIM1'))) {
                    results.dkim = true;
                    break;
                }
            } catch (e) { continue; }
        }

        const isVerified = results.spf && results.dmarc && results.dkim;

        const updated = await prisma.domain.update({
            where: { id: domain.id },
            data: {
                spf_verified: results.spf,
                dmarc_verified: results.dmarc,
                dkim_verified: results.dkim,
                status: isVerified ? 'active' : 'retired',
                reputation_score: isVerified ? 0.9 : 0.1
            }
        });

        res.json({ success: true, results, domain: updated });
    } catch (e) {
        console.error('[DNS Verification Error]', e);
        res.status(500).json({ error: e.message });
    }
});

// Domains — admin only
apiRouter.post('/domains', requireRole('admin'), async (req, res) => {
    try {
        const { domain_name } = req.body;
        
        if (!domain_name) {
            return res.status(400).json({ error: 'Domain name is required.' });
        }
        
        // Basic domain format validation
        const domainRegex = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,61}[a-zA-Z0-9]?\.[a-zA-Z]{2,}$/;
        if (!domainRegex.test(domain_name)) {
            return res.status(400).json({ error: 'Invalid domain format.' });
        }
        
        const domain = await prisma.domain.create({ 
            data: { 
                ...req.body, 
                ...(req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? { workspaceId: req.headers['x-workspace-id'] } : {}),
                status: 'retired',
                reputation_score: 0.1,
                spf_verified: false,
                dkim_verified: false,
                dmarc_verified: false
            } 
        });
        res.json(domain);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/domains/:id', requireRole('admin'), async (req, res) => {
    try {
        const domain = await prisma.domain.update({ where: { id: req.params.id }, data: req.body });
        res.json(domain);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/domains/:id/verify-tracking', requireRole('admin'), async (req, res) => {
    try {
        const domain = await prisma.domain.findUnique({ where: { id: req.params.id } });
        if (!domain) return res.status(404).json({ error: 'Domain not found' });
        const trackingHost = (req.body.tracking_domain || domain.tracking_domain || `track.${domain.domain_name}`).trim().toLowerCase();
        let cnames = [];
        let verified = false;
        try {
            cnames = await dns.resolveCname(trackingHost);
            verified = cnames.length > 0;
        } catch {
            // Fallback: check if A/AAAA resolves in case proxied via Cloudflare
            try {
                const addrs = await dns.resolve4(trackingHost);
                verified = addrs.length > 0;
            } catch { verified = false; }
        }
        const updated = await prisma.domain.update({
            where: { id: domain.id },
            data: { tracking_domain: trackingHost, tracking_verified: verified }
        });
        await logEvent('TRACKING_DOMAIN_CHECK', { domain: trackingHost, result: verified ? 'verified' : 'cname_missing' });
        res.json({ success: verified, domain: updated, cnames });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/domains/:id', requireRole('admin'), async (req, res) => {
    try {
        await prisma.domain.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// 📧 AUTHENTICATED IDENTITY VERIFIER (Real-Time SMTP/IMAP Handshake)
apiRouter.post('/inboxes/test-connection', requireRole('admin'), async (req, res) => {
    const { smtp_host, smtp_port, smtp_user, smtp_pass, imap_host, imap_port, provider } = req.body;

    if (!smtp_host || !smtp_user || !smtp_pass) return res.status(400).json({ error: 'Incomplete credentials for verification.' });

    // Enforce user-requested 30s verification duration
    await new Promise(resolve => setTimeout(resolve, 30000));

    const results = { smtp: false, imap: false, error: null };

    // 1. SMTP Handshake
    try {
        const transporter = nodemailer.createTransport({
            host: smtp_host,
            port: parseInt(smtp_port),
            secure: parseInt(smtp_port) === 465,
            auth: { user: smtp_user, pass: smtp_pass },
            connectionTimeout: 10000
        });
        await transporter.verify();
        results.smtp = true;
    } catch (e) {
        results.smtp = false;
        results.error = `SMTP Failure: ${e.message}`;
    }

    // 2. IMAP Handshake (Only if IMAP details provided)
    if (imap_host && results.smtp) {
        const client = new ImapFlow({
            host: imap_host,
            port: parseInt(imap_port),
            secure: true,
            auth: { user: smtp_user, pass: smtp_pass },
            logger: false
        });
        try {
            await client.connect();
            await client.logout();
            results.imap = true;
        } catch (e) {
            results.imap = false;
            results.error = results.error ? `${results.error} | IMAP Failure: ${e.message}` : `IMAP Failure: ${e.message}`;
        }
    } else {
        results.imap = true; // Skip IMAP if not provided (some relays only have SMTP)
    }

    if (results.smtp && results.imap) {
        res.json({ success: true, message: 'Identity authenticated via real-time handshake.' });
    } else {
        res.status(401).json({ success: false, error: results.error });
    }
});

// Inboxes — admin only
apiRouter.post('/inboxes', requireRole('admin'), async (req, res) => {
    try {
        const { email, display_name, domainId, smtp_host, smtp_port, smtp_user, smtp_pass } = req.body;
        
        // Validate required fields
        if (!email || !display_name || !domainId || !smtp_host || !smtp_user || !smtp_pass) {
            return res.status(400).json({ error: 'All required fields must be provided.' });
        }
        
        // Validate email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ error: 'Invalid email format.' });
        }
        
        // Verify domain exists and is verified
        const domain = await prisma.domain.findUnique({ where: { id: domainId } });
        if (!domain) {
            return res.status(400).json({ error: 'Domain not found.' });
        }
        
        if (domain.status !== 'active') {
            return res.status(400).json({ error: 'Domain must be verified and active before adding inboxes.' });
        }
        
        const wsId = req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? req.headers['x-workspace-id'] : null;
        const data = { ...req.body, ...(wsId ? { workspaceId: wsId } : {}) };
        if (data.smtp_pass) {
            data.smtp_pass = encrypt(data.smtp_pass);
        }
        
        const inbox = await prisma.inbox.create({ data });
        res.json(inbox);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Bulk CSV Inbox Import
apiRouter.post('/inboxes/bulk', requireRole('admin'), async (req, res) => {
    try {
        const { rows } = req.body;
        if (!Array.isArray(rows) || rows.length === 0) {
            return res.status(400).json({ error: 'No inbox rows provided.' });
        }
        const domains = await prisma.domain.findMany();
        const domainMap = new Map(domains.map(d => [d.domain_name.toLowerCase(), d]));
        let created = 0;
        let skipped = 0;
        const errors = [];

        for (const r of rows.slice(0, 200)) {
            const email = String(r.email || '').trim().toLowerCase();
            if (!email || !email.includes('@')) { skipped++; continue; }
            const domName = email.split('@')[1];
            const domain = domainMap.get(domName);
            if (!domain) {
                skipped++;
                errors.push(`${email}: domain ${domName} not added in Domains`);
                continue;
            }
            const existing = await prisma.inbox.findUnique({ where: { email } });
            if (existing) { skipped++; continue; }
            if (!r.smtp_host || !r.smtp_pass) {
                skipped++;
                errors.push(`${email}: missing smtp_host or smtp_pass`);
                continue;
            }
            await prisma.inbox.create({
                data: {
                    email,
                    display_name: r.display_name || email.split('@')[0],
                    domainId: domain.id,
                    provider: r.provider || 'Custom SMTP',
                    smtp_host: r.smtp_host,
                    smtp_port: parseInt(r.smtp_port) || 587,
                    smtp_user: r.smtp_user || email,
                    smtp_pass: encrypt(String(r.smtp_pass)),
                    imap_host: r.imap_host || null,
                    imap_port: r.imap_port ? parseInt(r.imap_port) : 993,
                    daily_limit: parseInt(r.daily_limit) || 35,
                    status: 'active',
                    warmup_complete: true,
                    health_score: 0.9,
                    reputation_score: 0.9
                }
            });
            created++;
        }
        await logEvent('INBOX_BULK_IMPORT', { result: `Imported ${created}, skipped ${skipped}` });
        res.json({ success: true, created, skipped, errors: errors.slice(0, 10) });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Test All Inboxes SMTP connectivity
apiRouter.post('/inboxes/test-all', requireRole('admin'), async (req, res) => {
    try {
        const inboxes = await prisma.inbox.findMany();
        const results = [];
        for (const box of inboxes) {
            try {
                const transporter = nodemailer.createTransport({
                    host: box.smtp_host,
                    port: box.smtp_port,
                    secure: box.smtp_port === 465,
                    auth: { user: box.smtp_user, pass: decrypt(box.smtp_pass) },
                    connectionTimeout: 8000
                });
                await transporter.verify();
                results.push({ id: box.id, email: box.email, ok: true });
            } catch (e) {
                results.push({ id: box.id, email: box.email, ok: false, error: e.message });
            }
        }
        res.json({ total: results.length, passed: results.filter(r => r.ok).length, results });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/inboxes/:id', requireRole('admin'), async (req, res) => {
    try {
        const wsId = req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? req.headers['x-workspace-id'] : null;
        const data = { ...req.body, ...(wsId ? { workspaceId: wsId } : {}) };
        if (data.smtp_pass && !data.smtp_pass.includes(':')) {
            data.smtp_pass = encrypt(data.smtp_pass);
        }
        if (data.daily_limit !== undefined) {
            const limit = parseInt(data.daily_limit);
            if (isNaN(limit) || limit < 1 || limit > 500) {
                return res.status(400).json({ error: 'daily_limit must be between 1 and 500' });
            }
            data.daily_limit = limit;
        }
        const inbox = await prisma.inbox.update({ where: { id: req.params.id }, data });
        res.json(inbox);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/inboxes/:id', requireRole('admin'), async (req, res) => {
    try {
        await prisma.inbox.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Webhooks — admin only
apiRouter.post('/webhooks', requireRole('admin'), async (req, res) => {
    try {
        const wsId = req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== 'default' ? req.headers['x-workspace-id'] : null;
        const webhook = await prisma.webhook.create({ data: { ...req.body, ...(wsId ? { workspaceId: wsId } : {}) } });
        res.json(webhook);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/webhooks/:id', requireRole('admin'), async (req, res) => {
    try {
        await prisma.webhook.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/webhooks/:id', requireRole('admin'), async (req, res) => {
    try {
        const webhook = await prisma.webhook.update({ where: { id: req.params.id }, data: req.body });
        res.json(webhook);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/webhooks/:id/test', requireRole('admin'), async (req, res) => {
    const crypto = require('crypto');
    try {
        const webhook = await prisma.webhook.findUnique({ where: { id: req.params.id } });
        if (!webhook) return res.status(404).json({ error: 'Webhook not found' });

        const payload = {
            event: webhook.events[0] || 'test_event',
            ts: new Date().toISOString(),
            data: { message: 'Test event from OutReachForge', lead_email: 'test@example.com' }
        };

        const bodyStr = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', webhook.secret).update(bodyStr).digest('hex');

        // Fire request in background
        fetch(webhook.url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-OutReachForge-Signature': signature,
                'User-Agent': 'OutReachForge-Webhook-Engine/1.0'
            },
            body: bodyStr
        }).catch(err => console.error('[Webhook Test Error]', err));

        res.json({ success: true, payload, signature });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// API Keys — admin only
apiRouter.post('/apikeys', requireRole('admin'), async (req, res) => {
    try {
        const apiKey = await prisma.apiKey.create({ data: req.body });
        res.json(apiKey);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/apikeys/:id', requireRole('admin'), async (req, res) => {
    try {
        await prisma.apiKey.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/apikeys/:id', requireRole('admin'), async (req, res) => {
    try {
        const apiKey = await prisma.apiKey.update({ where: { id: req.params.id }, data: req.body });
        res.json(apiKey);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Users — admin only (non-admins cannot manage other users)
apiRouter.post('/users', requireRole('admin'), async (req, res) => {
    try {
        const { name, email, password, role, active } = req.body;

        // Validate required fields
        if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are all required.' });
        if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
        if (!['admin', 'campaign_manager', 'viewer'].includes(role)) return res.status(400).json({ error: 'Invalid role specified.' });

        // Check for duplicate email BEFORE attempting insert
        const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
        if (existing) {
            return res.status(409).json({ error: `A user with email "${email}" already exists. Use a different email address or update the existing user's role instead.` });
        }

        const hashed = await bcrypt.hash(password, BCRYPT_ROUNDS);
        const user = await prisma.user.create({
            data: { name, email: email.toLowerCase().trim(), password: hashed, role, active: active !== false }
        });
        const { password: _pw, ...safeUser } = user;
        await logEvent('USER_INVITE', { lead: user.email, result: `Role: ${user.role}`, user: req.user.email });
        res.json(safeUser);
    } catch (e) {
        // Catch Prisma unique constraint as a fallback safety net
        if (e.code === 'P2002' && e.meta?.target?.includes('email')) {
            return res.status(409).json({ error: 'A user with this email already exists.' });
        }
        res.status(500).json({ error: e.message });
    }
});


apiRouter.patch('/users/:id', requireRole('admin'), async (req, res) => {
    try {
        // Prevent role escalation to admin by non-admins (already enforced at route level, extra safety)
        if (req.body.password) {
            req.body.password = await bcrypt.hash(req.body.password, BCRYPT_ROUNDS);
        }
        const user = await prisma.user.update({ where: { id: req.params.id }, data: req.body });
        const { password: _pw, ...safeUser } = user;
        res.json(safeUser);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/users/:id', requireRole('admin'), async (req, res) => {
    try {
        if (req.params.id === req.user.id) return res.status(400).json({ error: 'Cannot delete your own account.' });
        await prisma.user.delete({ where: { id: req.params.id } });
        await logEvent('USER_DELETE', { lead: req.params.id, result: 'removed', user: req.user.email });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════
// UNIBOX (UNIFIED MASTER INBOX)
// ══════════════════════════════════════════════════════════════
apiRouter.get('/unibox/threads', async (req, res) => {
    try {
        const { filter = 'all', campaignId, q } = req.query;
        const leads = await prisma.lead.findMany({
            where: {
                ...(campaignId ? { campaignId } : {}),
                OR: [{ status: 'replied' }, { status: 'sent' }]
            },
            include: { campaign: { select: { id: true, name: true } } },
            orderBy: { last_contacted: 'desc' },
            take: 200
        });

        const leadIds = leads.map(l => l.id);
        const messages = leadIds.length > 0 ? await prisma.emailMessage.findMany({
            where: { leadId: { in: leadIds } },
            orderBy: { createdAt: 'desc' }
        }) : [];

        const msgByLead = new Map();
        const unreadByLead = new Map();
        const hasInbound = new Set();
        for (const m of messages) {
            if (!msgByLead.has(m.leadId)) msgByLead.set(m.leadId, m);
            if (m.direction === 'inbound') {
                hasInbound.add(m.leadId);
                if (!m.isRead) unreadByLead.set(m.leadId, (unreadByLead.get(m.leadId) || 0) + 1);
            }
        }

        let threads = leads
            .filter(l => l.status === 'replied' || hasInbound.has(l.id) || msgByLead.has(l.id))
            .map(l => {
                const lastMsg = msgByLead.get(l.id);
                return {
                    lead: l,
                    campaignName: l.campaign?.name || 'Direct',
                    lastMessage: lastMsg || null,
                    unreadCount: unreadByLead.get(l.id) || 0,
                    hasReply: l.status === 'replied' || hasInbound.has(l.id)
                };
            });

        const nowTs = Date.now();
        const isSnoozed = (t) => t.lead.snoozed_until && new Date(t.lead.snoozed_until).getTime() > nowTs;

        if (filter === 'snoozed') threads = threads.filter(isSnoozed);
        else if (filter === 'unread') threads = threads.filter(t => t.unreadCount > 0 && !isSnoozed(t));
        else if (filter === 'replied') threads = threads.filter(t => t.hasReply && !isSnoozed(t));
        else if (filter !== 'all') threads = threads.filter(t => (t.lead.category || 'neutral') === filter);

        if (q && typeof q === 'string') {
            const ql = q.toLowerCase();
            threads = threads.filter(t =>
                t.lead.email.toLowerCase().includes(ql) ||
                `${t.lead.first_name || ''} ${t.lead.last_name || ''}`.toLowerCase().includes(ql) ||
                (t.lead.company || '').toLowerCase().includes(ql) ||
                (t.lastMessage?.subject || '').toLowerCase().includes(ql)
            );
        }

        threads.sort((a, b) => {
            const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
            const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
            return tb - ta;
        });

        res.json({ threads });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.get('/unibox/threads/:leadId', async (req, res) => {
    try {
        const lead = await prisma.lead.findUnique({
            where: { id: req.params.leadId },
            include: { campaign: true }
        });
        if (!lead) return res.status(404).json({ error: 'Lead not found' });

        await prisma.emailMessage.updateMany({
            where: { leadId: lead.id, direction: 'inbound', isRead: false },
            data: { isRead: true }
        });

        const messages = await prisma.emailMessage.findMany({
            where: { leadId: lead.id },
            orderBy: { createdAt: 'asc' }
        });

        res.json({ lead, messages });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/unibox/reply', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { leadId, inboxId, subject, body, cc, forwardTo } = req.body;
        if (!leadId || !body) return res.status(400).json({ error: 'leadId and body are required.' });

        const lead = await prisma.lead.findUnique({ where: { id: leadId } });
        if (!lead) return res.status(404).json({ error: 'Lead not found.' });

        let inbox = inboxId ? await prisma.inbox.findUnique({ where: { id: inboxId }, include: { domain: true } }) : null;
        if (!inbox) {
            const lastMsg = await prisma.emailMessage.findFirst({ where: { leadId, inboxId: { not: null } }, orderBy: { createdAt: 'desc' } });
            if (lastMsg?.inboxId) {
                inbox = await prisma.inbox.findUnique({ where: { id: lastMsg.inboxId }, include: { domain: true } });
            }
        }
        if (!inbox) {
            inbox = await prisma.inbox.findFirst({ where: { status: 'active' }, include: { domain: true } });
        }
        if (!inbox) return res.status(400).json({ error: 'No active sending inbox available.' });

        const transporter = nodemailer.createTransport({
            host: inbox.smtp_host,
            port: inbox.smtp_port,
            secure: inbox.smtp_port === 465,
            auth: { user: inbox.smtp_user, pass: decrypt(inbox.smtp_pass) },
            tls: { rejectUnauthorized: false }
        });

        const domainName = inbox.domain?.domain_name || inbox.email.split('@')[1];
        const msgId = `<unibox.${lead.id}.${Date.now()}@${domainName}>`;
        const finalSubject = subject || 'Re: Following up';
        const fullBody = inbox.signature && inbox.signature.trim() && !body.includes(inbox.signature.trim())
            ? `${body}\n\n${inbox.signature.trim()}`
            : body;
        const htmlBody = fullBody.replace(/\n/g, '<br>');
        const targetTo = (forwardTo && forwardTo.trim()) ? forwardTo.trim() : lead.email;

        await transporter.sendMail({
            from: { name: inbox.display_name || inbox.email.split('@')[0], address: inbox.email },
            replyTo: inbox.email,
            to: targetTo,
            ...(cc && cc.trim() ? { cc: cc.trim() } : {}),
            subject: finalSubject,
            text: fullBody,
            html: htmlBody,
            messageId: msgId,
            ...(!forwardTo && lead.last_message_id ? { inReplyTo: lead.last_message_id, references: lead.last_message_id } : {})
        });

        const [savedMsg] = await prisma.$transaction([
            prisma.emailMessage.create({
                data: {
                    messageId: msgId,
                    inReplyTo: !forwardTo ? (lead.last_message_id || null) : null,
                    direction: 'outbound',
                    fromEmail: inbox.email,
                    toEmail: targetTo,
                    subject: finalSubject,
                    bodyText: fullBody,
                    bodyHtml: htmlBody,
                    inboxId: inbox.id,
                    leadId: lead.id,
                    campaignId: lead.campaignId,
                    isRead: true
                }
            }),
            prisma.lead.update({
                where: { id: lead.id },
                data: { last_contacted: new Date(), last_message_id: msgId }
            }),
            prisma.auditLog.create({
                data: {
                    event: 'UNIBOX_REPLY',
                    lead: lead.email,
                    domain: inbox.email,
                    result: 'Reply sent from Unibox',
                    user: req.user?.email || 'admin'
                }
            })
        ]);

        res.json({ success: true, message: savedMsg });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.patch('/unibox/leads/:id/status', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { category, suppressed } = req.body;
        const lead = await prisma.lead.update({
            where: { id: req.params.id },
            data: {
                ...(category !== undefined ? { category } : {}),
                ...(category === 'interested' ? { pipeline_stage: 'interested' } : {}),
                ...(suppressed !== undefined ? { suppressed, suppression_reason: suppressed ? `unibox_${category || 'manual'}` : null } : {})
            }
        });
        if (category && !suppressed) {
            await triggerSubsequencesForLead(lead.id, category);
        }
        res.json({ success: true, lead });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.patch('/unibox/leads/:id/snooze', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { snoozed_until } = req.body;
        const lead = await prisma.lead.update({
            where: { id: req.params.id },
            data: { snoozed_until: snoozed_until ? new Date(snoozed_until) : null }
        });
        res.json({ success: true, lead });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/unibox/bulk-status', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { leadIds, category, suppressed } = req.body;
        if (!Array.isArray(leadIds) || leadIds.length === 0) return res.status(400).json({ error: 'leadIds required' });
        await prisma.lead.updateMany({
            where: { id: { in: leadIds } },
            data: {
                ...(category !== undefined ? { category } : {}),
                ...(suppressed !== undefined ? { suppressed, suppression_reason: suppressed ? 'unibox_bulk' : null } : {})
            }
        });
        res.json({ success: true, count: leadIds.length });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.get('/unibox/templates', async (req, res) => {
    try {
        const templates = await prisma.replyTemplate.findMany({ orderBy: { createdAt: 'desc' } });
        res.json(templates);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/unibox/templates', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { name, subject, body } = req.body;
        if (!name || !body) return res.status(400).json({ error: 'Template name and body are required.' });
        const tpl = await prisma.replyTemplate.create({ data: { name, subject: subject || '', body } });
        res.json(tpl);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/unibox/templates/:id', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        await prisma.replyTemplate.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.patch('/leads/:id/pipeline', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { pipeline_stage, deal_value } = req.body;
        const lead = await prisma.lead.update({
            where: { id: req.params.id },
            data: {
                ...(pipeline_stage !== undefined ? { pipeline_stage } : {}),
                ...(deal_value !== undefined ? { deal_value: parseFloat(deal_value) || 0 } : {})
            }
        });
        res.json({ success: true, lead });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════
// WARMUP SEEDS, EMAIL VERIFICATION & DNSBL BLACKLIST CHECKS
// ══════════════════════════════════════════════════════════════
apiRouter.get('/warmup/seeds', async (req, res) => {
    try {
        const setting = await prisma.setting.findUnique({ where: { key: 'warmup_seeds' } });
        const { WARMUP_SEEDS } = require('./workers/warmupWorker');
        const seeds = setting?.value ? JSON.parse(setting.value) : WARMUP_SEEDS;
        res.json({ seeds });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/warmup/seeds', requireRole('admin'), async (req, res) => {
    try {
        const seeds = Array.isArray(req.body.seeds) ? req.body.seeds.map(s => String(s).trim().toLowerCase()).filter(Boolean) : [];
        await prisma.setting.upsert({
            where: { key: 'warmup_seeds' },
            create: { key: 'warmup_seeds', value: JSON.stringify(seeds) },
            update: { value: JSON.stringify(seeds) }
        });
        res.json({ success: true, seeds });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/warmup/run-now', requireRole('admin'), async (req, res) => {
    try {
        const { runWarmupCycle } = require('./workers/warmupWorker');
        runWarmupCycle();
        res.json({ success: true, message: 'Warmup cycle triggered in background.' });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 1-Click Inbox Placement Test (Primary vs Promotions vs Spam via IMAP)
apiRouter.post('/deliverability/placement-test', requireRole('admin'), async (req, res) => {
    try {
        const { inboxId } = req.body || {};
        const sender = inboxId
            ? await prisma.inbox.findUnique({ where: { id: inboxId } })
            : await prisma.inbox.findFirst({ where: { status: { in: ['active', 'warming'] } } });
        if (!sender) return res.status(404).json({ error: 'No sending inbox found.' });

        const seeds = await prisma.inbox.findMany({
            where: { id: { not: sender.id }, imap_host: { not: null } },
            take: 3
        });
        if (seeds.length === 0) {
            return res.status(400).json({ error: 'Need at least 1 other inbox with IMAP configured to run a placement test.' });
        }

        const token = `OF-PT-${Date.now().toString(36).toUpperCase()}`;
        const transporter = nodemailer.createTransport({
            host: sender.smtp_host,
            port: sender.smtp_port,
            secure: sender.smtp_port === 465,
            auth: { user: sender.smtp_user, pass: decrypt(sender.smtp_pass) },
            tls: { rejectUnauthorized: false }
        });

        for (const seed of seeds) {
            await transporter.sendMail({
                from: `"${sender.display_name || sender.email}" <${sender.email}>`,
                to: seed.email,
                subject: `Quick check [${token}]`,
                text: `Hi ${seed.display_name || 'there'},\n\nChecking deliverability placement for ${sender.email}.\n\nBest,\n${sender.display_name || 'Team'}`
            });
        }

        await new Promise(r => setTimeout(r, 5000));

        const checks = [];
        for (const seed of seeds) {
            let placement = 'Pending';
            const client = new ImapFlow({
                host: seed.imap_host,
                port: seed.imap_port || 993,
                secure: true,
                auth: { user: seed.smtp_user, pass: decrypt(seed.smtp_pass) },
                logger: false
            });
            try {
                await client.connect();
                const folders = [
                    { name: 'INBOX', label: 'Primary' },
                    { name: '[Gmail]/Promotions', label: 'Promotions' },
                    { name: 'Promotions', label: 'Promotions' },
                    { name: '[Gmail]/Spam', label: 'Spam' },
                    { name: 'Spam', label: 'Spam' },
                    { name: 'Junk', label: 'Spam' }
                ];
                for (const f of folders) {
                    try {
                        const lock = await client.getMailboxLock(f.name);
                        try {
                            const uids = await client.search({ subject: token });
                            if (uids && uids.length > 0) {
                                placement = f.label;
                                break;
                            }
                        } finally {
                            lock.release();
                        }
                    } catch { /* folder missing */ }
                }
                await client.logout();
            } catch (err) {
                placement = `Error: ${err.message}`;
            }
            checks.push({ seedEmail: seed.email, provider: seed.provider, placement });
        }

        const primaryCount = checks.filter(c => c.placement === 'Primary').length;
        const placementScore = checks.length > 0 ? Math.round((primaryCount / checks.length) * 100) : 0;
        await logEvent('INBOX_PLACEMENT_TEST', { domain: sender.email, result: `Primary: ${primaryCount}/${checks.length} (${placementScore}%)` });
        res.json({ sender: sender.email, token, placementScore, checks });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/leads/verify', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { leadIds, suppressInvalid = true, deep = false } = req.body || {};
        const leads = await prisma.lead.findMany({
            where: Array.isArray(leadIds) && leadIds.length > 0
                ? { id: { in: leadIds } }
                : { status: 'pending', suppressed: false },
            take: deep ? 50 : 250
        });

        let valid = 0, risky = 0, invalid = 0;
        const results = [];
        for (const lead of leads) {
            const check = await verifyEmailLocal(lead.email, { deep: !!deep });
            results.push({ id: lead.id, ...check });
            if (check.status === 'valid') valid++;
            else if (check.status === 'risky') risky++;
            else invalid++;

            const cf = typeof lead.custom_fields === 'object' && lead.custom_fields ? lead.custom_fields : {};
            await prisma.lead.update({
                where: { id: lead.id },
                data: {
                    custom_fields: { ...cf, verification: check.status, verification_reason: check.reason, mx: check.mxHost },
                    ...(suppressInvalid && !check.valid ? { suppressed: true, suppression_reason: `invalid_email:${check.reason}`, status: 'bounced' } : {})
                }
            });
        }

        res.json({ total: leads.length, valid, risky, invalid, results });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/domains/:id/blacklist-check', requireRole('admin'), async (req, res) => {
    try {
        const domain = await prisma.domain.findUnique({ where: { id: req.params.id } });
        if (!domain) return res.status(404).json({ error: 'Domain not found' });

        let ip = null;
        try {
            const ips = await dns.resolve4(domain.domain_name);
            ip = ips[0] || null;
        } catch {
            try {
                const mx = await dns.resolveMx(domain.domain_name);
                if (mx?.[0]?.exchange) {
                    const mxIps = await dns.resolve4(mx[0].exchange);
                    ip = mxIps[0] || null;
                }
            } catch { /* no ip */ }
        }

        const dnsbls = [
            { name: 'Spamhaus ZEN', host: 'zen.spamhaus.org' },
            { name: 'SpamCop', host: 'bl.spamcop.net' },
            { name: 'Barracuda', host: 'b.barracudacentral.org' }
        ];

        const checks = [];
        if (ip) {
            const rev = ip.split('.').reverse().join('.');
            for (const bl of dnsbls) {
                try {
                    const ans = await dns.resolve4(`${rev}.${bl.host}`);
                    checks.push({ list: bl.name, listed: true, detail: ans.join(', ') });
                } catch {
                    checks.push({ list: bl.name, listed: false, detail: 'Clean' });
                }
            }
        } else {
            for (const bl of dnsbls) {
                checks.push({ list: bl.name, listed: false, detail: 'No A/MX IP resolved' });
            }
        }

        res.json({ domain: domain.domain_name, ip, checks });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.get('/dnc', async (req, res) => {
    try {
        const setting = await prisma.setting.findUnique({ where: { key: 'dnc_list' } });
        const entries = setting?.value ? JSON.parse(setting.value) : [];
        res.json({ entries });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/dnc', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const entries = Array.isArray(req.body.entries)
            ? [...new Set(req.body.entries.map(x => String(x).trim().toLowerCase()).filter(Boolean))]
            : [];
        await prisma.setting.upsert({
            where: { key: 'dnc_list' },
            create: { key: 'dnc_list', value: JSON.stringify(entries) },
            update: { value: JSON.stringify(entries) }
        });
        res.json({ success: true, entries });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ══════════════════════════════════════════════════════════════
// AI COPILOT (BYOK MULTI-PROVIDER)
// ══════════════════════════════════════════════════════════════
apiRouter.post('/ai/test', requireRole('admin'), async (req, res) => {
    try {
        const override = req.body?.ai_provider ? req.body : null;
        const result = await callAI({
            system: 'Reply with exactly: OK',
            prompt: 'Ping',
            temperature: 0,
            maxTokens: 20,
            overrideConfig: override
        });
        res.json({ ok: true, reply: result.text.trim(), provider: result.provider, model: result.model });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

apiRouter.post('/ai/generate-sequence', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { offer, icp = 'B2B decision makers', tone = 'conversational, concise', stepsCount = 3 } = req.body || {};
        if (!offer) return res.status(400).json({ error: 'Describe your offer first.' });

        const count = Math.min(Math.max(parseInt(stepsCount) || 3, 1), 6);
        const prompt = `Create a ${count}-step cold email sequence for this offer: "${offer}".
Target ICP: ${icp}. Tone: ${tone}.
Rules:
- Use {{first_name}}, {{company}}, and {{sender_name}} variables.
- Include natural {spintax|variations} in greetings/CTAs.
- Keep each email under 100 words, plain-text friendly, no spammy buzzwords.
- Return ONLY valid JSON array: [{"step":1,"delay_days":0,"subject":"...","body":"..."}, ...]`;

        const out = await callAI({
            system: 'You are an expert B2B cold email copywriter. Output ONLY valid JSON array, no markdown fences.',
            prompt,
            temperature: 0.7,
            maxTokens: 1600
        });

        const cleaned = out.text.replace(/```json|```/gi, '').trim();
        const steps = JSON.parse(cleaned);
        if (!Array.isArray(steps)) throw new Error('AI returned unexpected format.');
        res.json({ steps });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/ai/spintax', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { text } = req.body || {};
        if (!text) return res.status(400).json({ error: 'Text is required.' });

        const out = await callAI({
            system: 'You rewrite cold email copy to include natural {option1|option2|option3} spintax while preserving all {{variables}} intact. Output ONLY the rewritten text.',
            prompt: text,
            temperature: 0.6,
            maxTokens: 800
        });
        res.json({ spintaxText: out.text.trim() });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/ai/draft-reply', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { leadId, instruction = 'Write a helpful, concise reply moving toward a quick call.' } = req.body || {};
        if (!leadId) return res.status(400).json({ error: 'leadId is required.' });

        const [lead, messages] = await Promise.all([
            prisma.lead.findUnique({ where: { id: leadId } }),
            prisma.emailMessage.findMany({ where: { leadId }, orderBy: { createdAt: 'asc' }, take: 10 })
        ]);
        if (!lead) return res.status(404).json({ error: 'Lead not found.' });

        const history = messages.map(m => `[${m.direction.toUpperCase()}] ${m.subject}\n${m.bodyText}`).join('\n---\n');
        const out = await callAI({
            system: 'You are a B2B sales rep replying in an email thread. Be warm, concise, human, and never pushy. Output only the reply body.',
            prompt: `Prospect: ${lead.first_name} ${lead.last_name || ''} (${lead.company || 'Unknown company'})\nInstruction: ${instruction}\n\nThread:\n${history}`,
            temperature: 0.6,
            maxTokens: 500
        });
        res.json({ draft: out.text.trim() });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

apiRouter.post('/ai/icebreaker', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { leadIds } = req.body || {};
        const leads = await prisma.lead.findMany({
            where: Array.isArray(leadIds) && leadIds.length > 0 ? { id: { in: leadIds } } : { status: 'pending', suppressed: false },
            take: 25
        });

        let updated = 0;
        for (const lead of leads) {
            const out = await callAI({
                system: 'Write ONE short, natural, non-cringey cold email opening line (max 20 words) personalized to the prospect. Output only the single sentence.',
                prompt: `Name: ${lead.first_name} ${lead.last_name || ''}, Company: ${lead.company || ''}, Industry: ${lead.industry || ''}, Website: ${lead.website || ''}, City: ${lead.city || ''}`,
                temperature: 0.7,
                maxTokens: 80
            });
            const cf = typeof lead.custom_fields === 'object' && lead.custom_fields ? lead.custom_fields : {};
            await prisma.lead.update({
                where: { id: lead.id },
                data: { custom_fields: { ...cf, icebreaker: out.text.trim().replace(/^"|"$/g, '') } }
            });
            updated++;
        }
        res.json({ success: true, updated });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Settings — admin only
apiRouter.post('/settings', requireRole('admin'), async (req, res) => {
    try {
        const s = await prisma.setting.upsert({
            where: { key: 'global_settings' },
            create: { key: 'global_settings', value: JSON.stringify(req.body) },
            update: { value: JSON.stringify(req.body) }
        });
        res.json({ success: true, updated: req.body });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════
// PART 2 ULTRA FEATURES: ENRICHMENT, AI SDR QUEUE, WORKSPACES, BOOKING SYNC
// ══════════════════════════════════════════════════════════════

// 1. Bulk AI Website Scraper + Icebreaker Enrichment
apiRouter.post('/leads/enrich', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const { leadIds } = req.body || {};
        const leads = await prisma.lead.findMany({
            where: Array.isArray(leadIds) && leadIds.length > 0
                ? { id: { in: leadIds } }
                : { suppressed: false, website: { not: null } },
            take: 30
        });
        let enriched = 0, failed = 0;
        for (const lead of leads) {
            try {
                const aiData = await enrichLeadWithAI(lead);
                const cf = typeof lead.custom_fields === 'object' && lead.custom_fields ? lead.custom_fields : {};
                await prisma.lead.update({
                    where: { id: lead.id },
                    data: {
                        custom_fields: {
                            ...cf,
                            ai_icebreaker: aiData.ai_icebreaker || cf.ai_icebreaker || '',
                            pain_point: aiData.pain_point || cf.pain_point || ''
                        }
                    }
                });
                enriched++;
            } catch {
                failed++;
            }
        }
        await logEvent('AI_LEAD_ENRICH', { result: `Enriched ${enriched} leads (${failed} failed)` });
        res.json({ success: true, total: leads.length, enriched, failed });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// 2. AI Autopilot SDR Queue (Human-in-the-Loop)
apiRouter.get('/ai-queue', async (req, res) => {
    try {
        const drafts = await prisma.aiDraft.findMany({
            where: { status: 'pending' },
            orderBy: { createdAt: 'desc' },
            take: 50
        });
        const leadIds = [...new Set(drafts.map(d => d.leadId))];
        const leads = leadIds.length > 0 ? await prisma.lead.findMany({ where: { id: { in: leadIds } } }) : [];
        const leadMap = new Map(leads.map(l => [l.id, l]));
        res.json({
            drafts: drafts.map(d => ({ ...d, lead: leadMap.get(d.leadId) || null }))
        });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/ai-queue/:id/approve', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        const draft = await prisma.aiDraft.findUnique({ where: { id: req.params.id } });
        if (!draft) return res.status(404).json({ error: 'Draft not found' });
        const lead = await prisma.lead.findUnique({ where: { id: draft.leadId } });
        if (!lead) return res.status(404).json({ error: 'Lead not found' });

        let inbox = draft.inboxId ? await prisma.inbox.findUnique({ where: { id: draft.inboxId }, include: { domain: true } }) : null;
        if (!inbox) inbox = await prisma.inbox.findFirst({ where: { status: 'active' }, include: { domain: true } });
        if (!inbox) return res.status(400).json({ error: 'No active sending inbox available.' });

        const finalBody = (req.body?.body || draft.body).trim();
        const finalSubject = (req.body?.subject || draft.subject).trim();
        const transporter = nodemailer.createTransport({
            host: inbox.smtp_host,
            port: inbox.smtp_port,
            secure: inbox.smtp_port === 465,
            auth: { user: inbox.smtp_user, pass: decrypt(inbox.smtp_pass) },
            tls: { rejectUnauthorized: false }
        });
        const domainName = inbox.domain?.domain_name || inbox.email.split('@')[1];
        const msgId = `<aisdr.${lead.id}.${Date.now()}@${domainName}>`;

        await transporter.sendMail({
            from: { name: inbox.display_name || inbox.email.split('@')[0], address: inbox.email },
            replyTo: inbox.email,
            to: lead.email,
            subject: finalSubject,
            text: finalBody,
            html: finalBody.replace(/\n/g, '<br>'),
            messageId: msgId,
            ...(lead.last_message_id ? { inReplyTo: lead.last_message_id, references: lead.last_message_id } : {})
        });

        await prisma.$transaction([
            prisma.aiDraft.update({ where: { id: draft.id }, data: { status: 'approved', body: finalBody, subject: finalSubject } }),
            prisma.emailMessage.create({
                data: {
                    messageId: msgId,
                    inReplyTo: lead.last_message_id || null,
                    direction: 'outbound',
                    fromEmail: inbox.email,
                    toEmail: lead.email,
                    subject: finalSubject,
                    bodyText: finalBody,
                    bodyHtml: finalBody.replace(/\n/g, '<br>'),
                    inboxId: inbox.id,
                    leadId: lead.id,
                    campaignId: lead.campaignId,
                    isRead: true
                }
            }),
            prisma.lead.update({ where: { id: lead.id }, data: { last_contacted: new Date(), last_message_id: msgId } }),
            prisma.auditLog.create({ data: { event: 'AI_SDR_SENT', lead: lead.email, domain: inbox.email, result: finalSubject, user: req.user.email } })
        ]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/ai-queue/:id/reject', requireMinRole('campaign_manager'), async (req, res) => {
    try {
        await prisma.aiDraft.update({ where: { id: req.params.id }, data: { status: 'rejected' } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// 3. Multi-Workspace / Agency Sub-Accounts + Read-Only Client Portal
apiRouter.get('/workspaces', async (req, res) => {
    try {
        const workspaces = await prisma.workspace.findMany({ orderBy: { createdAt: 'asc' } });
        res.json(workspaces);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.post('/workspaces', requireRole('admin'), async (req, res) => {
    try {
        const name = String(req.body?.name || '').trim();
        if (!name) return res.status(400).json({ error: 'Workspace name is required.' });
        const ws = await prisma.workspace.create({ data: { name } });
        res.json(ws);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

apiRouter.delete('/workspaces/:id', requireRole('admin'), async (req, res) => {
    try {
        await prisma.workspace.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/public/portal/:token', async (req, res) => {
    try {
        const ws = await prisma.workspace.findUnique({ where: { portalToken: req.params.token } });
        if (!ws) return res.status(404).json({ error: 'Client portal not found' });
        const [campaigns, leadsCount, repliedCount] = await Promise.all([
            prisma.campaign.findMany({
                where: { workspaceId: ws.id },
                select: { id: true, name: true, status: true, sent: true, opens: true, clicks: true, replied: true, bounced: true }
            }),
            prisma.lead.count({ where: { workspaceId: ws.id } }),
            prisma.lead.count({ where: { workspaceId: ws.id, status: 'replied' } })
        ]);
        res.json({ workspace: { id: ws.id, name: ws.name }, campaigns, leadsCount, repliedCount });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// 4. Inbound Booking Sync Webhook (Cal.com / Calendly -> auto-stop sequence)
app.post('/api/public/booking-webhook', async (req, res) => {
    try {
        const body = req.body || {};
        const candidateEmail = (
            body.email ||
            body.attendee_email ||
            body.payload?.attendees?.[0]?.email ||
            body.payload?.email ||
            ''
        ).toString().trim().toLowerCase();

        if (!candidateEmail || !candidateEmail.includes('@')) {
            return res.status(400).json({ error: 'No attendee email found in booking payload.' });
        }

        const lead = await prisma.lead.findUnique({ where: { email: candidateEmail } });
        if (!lead) return res.json({ success: true, matched: false });

        await prisma.$transaction([
            prisma.lead.update({
                where: { id: lead.id },
                data: {
                    category: 'meeting_booked',
                    pipeline_stage: 'meeting_booked',
                    suppressed: true,
                    suppression_reason: 'meeting_booked'
                }
            }),
            prisma.auditLog.create({
                data: { event: 'MEETING_BOOKED', lead: lead.email, result: 'Auto-stopped sequence via booking webhook', user: 'webhook' }
            })
        ]);
        dispatchWebhook('meeting.booked', { leadId: lead.id, email: lead.email, campaignId: lead.campaignId });
        res.json({ success: true, matched: true, leadId: lead.id });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Static files and SPA fallback (Production only)
// IMPORTANT: This MUST come after all API routes so Express processes
// API calls first, before falling through to the static file handler.
const path = require('path');
if (process.env.NODE_ENV === 'production') {
    // Serve built frontend assets (JS, CSS, images, etc.)
    app.use(express.static(path.join(__dirname, '../frontend/dist'), {
        index: false // Disable automatic index.html serving so our catch-all controls it
    }));

    // For any unknown /api/* route, return a proper JSON 404
    app.use((req, res, next) => {
        if (req.path.startsWith('/api')) {
            return res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
        }
        next();
    });

    // SPA fallback: serve index.html for all non-API, non-asset routes
    app.use((req, res) => {
        res.sendFile(path.join(__dirname, '../frontend/dist/index.html'));
    });
}

// Note: Health monitoring is handled by cronWorker.js
// This keeps the main API server focused on request handling

// ══════════════════════════════════════════════════════════════
// FORGE OPTIMIZER: GENETIC ABZ RECONFIGURATION ENGINE (CRON)
// ══════════════════════════════════════════════════════════════

// Every hour at minute 5, analyze variant performance and re-weight traffic
cron.schedule('5 * * * *', async () => {
    console.log(`[FORGE-OPTIMIZER ${new Date().toISOString()}] Reconfiguring Genetic Weights...`);
    try {
        const steps = await prisma.sequenceStep.findMany({});

        for (const step of steps) {
            const variants = step.variants || [];
            if (variants.length <= 1) continue;

            // 1. Calculate Score (Replies / Sends with a laplace-style smoothing)
            let winnerId = variants[0].id;
            let maxScore = -1;

            const scores = variants.map(v => {
                const sends = v.sends || 0;
                const replies = v.replies || 0;
                // Score = Reply Rate. Minimum 20 sends for a variant to be considered a 'proven' winner.
                const score = sends > 20 ? (replies / sends) : 0.05;
                if (score > maxScore) {
                    maxScore = score;
                    winnerId = v.id;
                }
                return { id: v.id, score };
            });

            // 2. Distribute Weights (80/20 Rule)
            const winnerWeight = 0.80;
            const loserWeight = 0.20 / (variants.length - 1);

            const updatedVariants = variants.map(v => ({
                ...v,
                weight: v.id === winnerId ? winnerWeight : loserWeight
            }));

            await prisma.sequenceStep.update({
                where: { id: step.id },
                data: { variants: updatedVariants },
            });

            console.log(`🧠 OPTIMIZER: Step ${step.step} Updated. Winner: ${winnerId} (80% traffic).`);
        }

        await logEvent('OPTIMIZER_SYNC', { result: 'All Active Sequences recalibrated.', user: 'optimizer-ai' });
    } catch (e) {
        console.error('[OPTIMIZER ERROR]', e);
    }
});

// Setup server using async to allow database connection check
async function bootstrap() {
    try {
        await prisma.$connect();
        if (isDesktopMode()) {
            await ensureSqliteSchema(prisma);
            console.log('✅ Desktop SQLite Database Ready');
            require('./workers/emailWorker');
            require('./workers/cronWorker');
            require('./workers/replyMonitor');
            require('./workers/warmupWorker');
            console.log('✅ In-Process Workers Started');
        } else {
            console.log('✅ PostgreSQL Connected via Prisma');
        }
    } catch (error) {
        console.error('❌ Failed to connect to Database:', error);
        if (require.main === module) process.exit(1);
        throw error;
    }

    return new Promise((resolve) => {
        const server = app.listen(PORT, () => {
            console.log(`🚀 API Server running on port ${PORT}`);
            resolve(server);
        });
    });
}

// Global error handlers to prevent crashes
process.on('uncaughtException', (err) => {
    console.error('❌ Uncaught Exception:', err.message);
    console.error(err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
});

if (require.main === module) {
    bootstrap();
}

module.exports = { app, startServer: bootstrap };
