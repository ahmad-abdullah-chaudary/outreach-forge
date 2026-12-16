const cron = require('node-cron');
const dns = require('dns').promises;
const { getPrisma } = require('../utils/db');
const { createQueue } = require('../utils/desktopQueue');
const { DateTime } = require('luxon');
const cityTimezones = require('city-timezones');
const dotenv = require('dotenv');
const { getEligibleInboxes, calculateHumanDelay, calculateEngagementScore, updateDomainStats, updateInboxStats, shouldPauseDomain, resetDailyCounters } = require('../utils/deliverability');
const { runWarmupCycle } = require('./warmupWorker');

dotenv.config({ path: '../.env', override: true });
const prisma = getPrisma();
const emailQueue = createQueue('email-send');

async function checkDomainHealth(domain) {
    console.log(`[Cron] Checking DNS for ${domain.domain_name}`);

    let spf = false;
    let dmarc = false;
    let dkim = false;

    try {
        const txtRecords = await dns.resolveTxt(domain.domain_name);
        spf = txtRecords.some(r => r.join('').includes('v=spf1'));
    } catch (e) { spf = false; }

    try {
        const dmarcRecords = await dns.resolveTxt(`_dmarc.${domain.domain_name}`);
        dmarc = dmarcRecords.some(r => r.join('').includes('v=DMARC1'));
    } catch (e) { dmarc = false; }

    try {
        const selectors = ['google', 'default', 'mandrill', 's1'];
        for (const selector of selectors) {
            try {
                const dkimRecords = await dns.resolveTxt(`${selector}._domainkey.${domain.domain_name}`);
                if (dkimRecords.some(r => r.join('').includes('v=DKIM1'))) {
                    dkim = true;
                    break;
                }
            } catch (e) { /* continue */ }
        }
    } catch (e) { dkim = false; }

    let score = 0;
    if (spf) score += 0.25;
    if (dkim) score += 0.40;
    if (dmarc) score += 0.35;

    await prisma.domain.update({
        where: { id: domain.id },
        data: {
            spf_verified: spf,
            dmarc_verified: dmarc,
            dkim_verified: dkim,
            reputation_score: score
        }
    });
}

function isWithinSendWindow(campaign, lead) {
    const startStr = campaign.send_window_start || '08:00';
    const endStr = campaign.send_window_end || '18:00';
    let tz = 'local';
    if (campaign.timezone_mode === 'lead_local' && lead?.city) {
        try {
            const matches = cityTimezones.lookupViaCity(lead.city);
            if (matches && matches.length > 0 && matches[0].timezone) {
                tz = matches[0].timezone;
            }
        } catch (e) { /* fallback to local */ }
    }
    const now = DateTime.now().setZone(tz);
    const allowedDays = Array.isArray(campaign.send_days) && campaign.send_days.length > 0
        ? campaign.send_days.map(d => d.toLowerCase().slice(0, 3))
        : ['mon', 'tue', 'wed', 'thu', 'fri'];
    const dayKey = now.toFormat('ccc').toLowerCase().slice(0, 3);
    if (!allowedDays.includes(dayKey)) return false;

    const [sh, sm] = startStr.split(':').map(Number);
    const [eh, em] = endStr.split(':').map(Number);
    const nowMins = now.hour * 60 + now.minute;
    const startMins = (sh || 0) * 60 + (sm || 0);
    const endMins = (eh || 23) * 60 + (em || 59);
    if (startMins <= endMins) {
        return nowMins >= startMins && nowMins <= endMins;
    }
    return nowMins >= startMins || nowMins <= endMins;
}

const mxEspCache = new Map();
async function detectRecipientEsp(email) {
    const dom = (email.split('@')[1] || '').toLowerCase();
    if (!dom) return 'other';
    if (mxEspCache.has(dom)) return mxEspCache.get(dom);
    let esp = 'other';
    try {
        const mx = await dns.resolveMx(dom);
        const hosts = mx.map(m => (m.exchange || '').toLowerCase()).join(' ');
        if (hosts.includes('google.com') || hosts.includes('googlemail.com')) esp = 'google';
        else if (hosts.includes('outlook.com') || hosts.includes('hotmail.com')) esp = 'microsoft';
    } catch { /* ignore */ }
    mxEspCache.set(dom, esp);
    return esp;
}

// 🕸️ AUTOMATED DISPATCHER: Picks up new leads & due follow-up steps in active campaigns
async function dispatchActiveCampaigns() {
    console.log('📡 Running Autonomous Dispatcher with Multi-Step & Schedule Window Optimization...');
    try {
        // Resume any OOO-paused leads whose return date + 1 day has arrived
        const dueOooLeads = await prisma.lead.findMany({
            where: { status: 'ooo_paused', ooo_resume_at: { lte: new Date() }, suppressed: false },
            take: 100
        });
        for (const oooLead of dueOooLeads) {
            await prisma.lead.update({
                where: { id: oooLead.id },
                data: {
                    status: (oooLead.sequence_step || 0) > 0 ? 'sent' : 'pending',
                    ooo_resume_at: null
                }
            });
            await prisma.auditLog.create({
                data: { event: 'OOO_RESUMED', lead: oooLead.email, result: 'Auto-resumed after OOO return date', user: 'system' }
            });
        }

        const activeCampaigns = await prisma.campaign.findMany({
            where: { status: 'active' },
            include: { sequence: { include: { steps: { orderBy: { step: 'asc' } } } } }
        });

        const dbSettings = await prisma.setting.findUnique({ where: { key: 'global_settings' } });
        const settings = dbSettings?.value ? JSON.parse(dbSettings.value) : { inter_email_delay_min: 30, inter_email_delay_max: 120 };

        for (const campaign of activeCampaigns) {
            const steps = campaign.sequence?.steps || [];
            if (steps.length === 0) continue;

            const remainingDaily = (campaign.daily_limit || 100) - (campaign.sent_today || 0);
            if (remainingDaily <= 0) {
                console.log(`[Dispatcher] Campaign "${campaign.name}" reached daily limit (${campaign.daily_limit}).`);
                continue;
            }

            // Get reputation-optimized eligible inboxes
            const eligibleInboxes = await getEligibleInboxes(campaign);
            if (eligibleInboxes.length === 0) {
                console.log(`[Dispatcher] No eligible inboxes for campaign "${campaign.name}".`);
                continue;
            }

            const maxStepNum = steps[steps.length - 1].step;

            // 1. Step 1 leads (pending) + Follow-up leads (sent, not replied/suppressed, sequence_step < maxStepNum)
            const [pendingLeads, sentLeads] = await Promise.all([
                prisma.lead.findMany({
                    where: { campaignId: campaign.id, status: 'pending', suppressed: false },
                    take: Math.min(100, remainingDaily)
                }),
                prisma.lead.findMany({
                    where: {
                        campaignId: campaign.id,
                        status: 'sent',
                        suppressed: false,
                        sequence_step: { lt: maxStepNum }
                    },
                    take: Math.min(100, remainingDaily)
                })
            ]);

            const dueJobs = [];
            const nowMs = Date.now();

            for (const lead of pendingLeads) {
                if (isWithinSendWindow(campaign, lead)) {
                    dueJobs.push({ lead, step: steps[0] });
                }
            }

            for (const lead of sentLeads) {
                const nextStep = steps.find(s => s.step > (lead.sequence_step || 0));
                if (!nextStep) continue;
                const delayMs = (nextStep.delay_days || 0) * 86400000;
                const lastContactMs = lead.last_contacted ? new Date(lead.last_contacted).getTime() : 0;
                if (nowMs - lastContactMs >= delayMs && isWithinSendWindow(campaign, lead)) {
                    dueJobs.push({ lead, step: nextStep });
                }
            }

            const cappedJobs = dueJobs
                .map(j => ({ ...j, score: calculateEngagementScore(j.lead) }))
                .sort((a, b) => b.score - a.score)
                .slice(0, remainingDaily);

            if (cappedJobs.length === 0) continue;

            console.log(`[Dispatcher] "${campaign.name}": ${cappedJobs.length} due email(s) | ${eligibleInboxes.length} eligible inboxes`);

            // Cross-inbox per-domain hourly throttling
            const hourlyCap = campaign.domain_hourly_cap || 50;
            const oneHourAgo = new Date(Date.now() - 3600000);
            const recentSends = await prisma.emailMessage.findMany({
                where: { direction: 'outbound', createdAt: { gte: oneHourAgo } },
                select: { inboxId: true }
            });
            const inboxToDomain = new Map(eligibleInboxes.map(ib => [ib.id, ib.domainId]));
            const domainHourlyCounts = new Map();
            for (const msg of recentSends) {
                const domId = inboxToDomain.get(msg.inboxId);
                if (domId) domainHourlyCounts.set(domId, (domainHourlyCounts.get(domId) || 0) + 1);
            }

            let cumulativeDelay = 0;

            for (let i = 0; i < cappedJobs.length; i++) {
                const { lead, step } = cappedJobs[i];
                const underCap = eligibleInboxes.filter(ib => (domainHourlyCounts.get(ib.domainId) || 0) < hourlyCap);
                if (underCap.length === 0) {
                    console.log(`[Dispatcher] Domain hourly cap (${hourlyCap}) reached for all pools in "${campaign.name}".`);
                    break;
                }

                // ESP Matching: prefer matching Google/Microsoft sender when available
                const targetEsp = await detectRecipientEsp(lead.email);
                let pool = underCap;
                if (targetEsp === 'google') {
                    const g = underCap.filter(ib => (ib.provider || '').toLowerCase().includes('google'));
                    if (g.length > 0) pool = g;
                } else if (targetEsp === 'microsoft') {
                    const m = underCap.filter(ib => /microsoft|outlook/i.test(ib.provider || ''));
                    if (m.length > 0) pool = m;
                }

                const selectedInbox = pool[i % pool.length];
                domainHourlyCounts.set(selectedInbox.domainId, (domainHourlyCounts.get(selectedInbox.domainId) || 0) + 1);

                const humanDelay = calculateHumanDelay(settings);
                cumulativeDelay += humanDelay;

                await emailQueue.add(`send-${lead.id}-step-${step.step}`, {
                    leadId: lead.id,
                    inboxId: selectedInbox.id,
                    stepId: step.id,
                    campaignId: campaign.id
                }, {
                    delay: i === 0 ? 0 : cumulativeDelay,
                    attempts: 3,
                    backoff: { type: 'exponential', delay: 30000 }
                });

                await prisma.lead.update({
                    where: { id: lead.id },
                    data: { status: 'queued' }
                });
            }
        }
    } catch (e) { console.error('[Dispatcher Error]', e); }
}

// Every minute: Check for new leads
cron.schedule('* * * * *', dispatchActiveCampaigns);

// Every hour: Health Audit
cron.schedule('0 * * * *', async () => {
    console.log('⏰ Running Hourly Health Audit...');
    const domains = await prisma.domain.findMany({
        where: { NOT: { status: 'retired' } }
    });
    for (const domain of domains) {
        await checkDomainHealth(domain);
    }
});

// Every 5 minutes: Protection Audit
cron.schedule('*/5 * * * *', async () => {
    const domains = await prisma.domain.findMany({ where: { status: 'active' } });
    const oneHourAgo = new Date(Date.now() - 3600000);
    for (const domain of domains) {
        const [sends, bounces] = await Promise.all([
            prisma.auditLog.count({ where: { domain: domain.domain_name, event: 'SEND', ts: { gte: oneHourAgo } } }),
            prisma.auditLog.count({ where: { domain: domain.domain_name, event: 'BOUNCE', ts: { gte: oneHourAgo } } })
        ]);
        const total = sends + bounces;
        if (total > 20 && (bounces / total) > 0.03) {
            await prisma.domain.update({ where: { id: domain.id }, data: { status: 'autolocked' } });
        }
    }
});

// 🛡️ WARMUP ENGINE: Auto-increments day and health for warming identities
async function processWarmupCycles() {
    console.log('[Warmup] Initiating global warmup progression sweep...');
    try {
        const warmingInboxes = await prisma.inbox.findMany({
            where: { status: 'warming', warmup_complete: false }
        });

        for (const inbox of warmingInboxes) {
            const nextDay = (inbox.warmup_day || 0) + 1;
            const nextScore = Math.min(1.0, (inbox.health_score || 0.1) + 0.04); // ~4% increase per day
            const isComplete = nextDay >= 21;

            await prisma.inbox.update({
                where: { id: inbox.id },
                data: {
                    warmup_day: nextDay,
                    health_score: nextScore,
                    warmup_complete: isComplete,
                    status: isComplete ? 'active' : 'warming' // Auto-graduate to active
                }
            });

            if (isComplete) {
                await prisma.auditLog.create({
                    data: {
                        event: 'WARMUP_GRADUATION',
                        domain: inbox.email,
                        result: 'Identity reached Day 21 and is now fully active.',
                        user: 'system-optimus'
                    }
                });
            }
        }
    } catch (e) { console.error('[Warmup Error]', e); }
}

// Every day at midnight: Reset daily send counters
cron.schedule('0 0 * * *', async () => {
    console.log('🌓 Midnight Sweep: Resetting daily send counters...');
    await prisma.$transaction([
        prisma.inbox.updateMany({ data: { sent_today: 0 } }),
        prisma.domain.updateMany({ data: { emails_today: 0 } }),
        prisma.campaign.updateMany({ data: { sent_today: 0 } })
    ]);
    console.log('✅ Daily counters reset.');
});

console.log('🚀 Health + Dispatcher Worker Started');
dispatchActiveCampaigns();

// Global error handlers
process.on('uncaughtException', (err) => {
    console.error('❌ Cron Worker Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Cron Worker Unhandled Rejection:', reason);
});

