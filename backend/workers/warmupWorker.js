/**
 * PEER-TO-PEER & SEED WARMUP ENGINE - OutReachForge
 *
 * 1. Sends natural plain-text warmup emails to peer inboxes + custom seed pool once per calendar day.
 * 2. Runs IMAP Spam-Rescue & Auto-Reply on peer inboxes:
 *    - Checks Junk/Spam folders for tagged warmup messages, moves them to INBOX, marks Flagged/Seen.
 *    - Sends organic in-thread replies back to build two-way engagement reputation.
 */

const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { getPrisma } = require('../utils/db');
const cron = require('node-cron');
const dotenv = require('dotenv');
const { decrypt } = require('../security');

dotenv.config({ path: '../.env', override: true });
const prisma = getPrisma();

const DEFAULT_WARMUP_SEEDS = [
    'ahmadabdullahchaudary@gmail.com',
    'johnpeter7245@gmail.com',
    'chaudaryglobal@gmail.com',
    'linqiby@gmail.com',
    'cinematicframes7@gmail.com',
    'iahmadabdullah4572@gmail.com',
    'imuhammadyaseen47@gmail.com',
];

const WARMUP_TEMPLATES = [
    { subject: 'Hey, quick check-in', body: `Hey,\n\nJust reaching out to touch base. Hope everything is going well on your end.\n\nLet me know if you ever want to connect.\n\nBest,\n{{name}}` },
    { subject: 'Thought of you', body: `Hi,\n\nI came across something interesting today and thought of you. Would love to share it sometime.\n\nHope all is well!\n\n{{name}}` },
    { subject: 'Re: Following up', body: `Hi,\n\nCircling back on this — let me know what you think when you get a chance.\n\nThanks,\n{{name}}` },
    { subject: 'Quick question', body: `Hi,\n\nHope your week is going well. Had a quick question I wanted to run by you — are you available for a brief chat?\n\nBest,\n{{name}}` },
    { subject: 'Checking in', body: `Hi,\n\nJust wanted to check in and see how things are going. It's been a while!\n\nWould love to catch up sometime.\n\n{{name}}` },
    { subject: 'Any thoughts?', body: `Hi,\n\nCurious to know your thoughts on something. Let me know when you get a chance.\n\nThanks,\n{{name}}` },
];

const WARMUP_REPLIES = [
    'Got it, thanks for reaching out! Let us catch up later this week.',
    'Sounds great — appreciate you sending this over. Talk soon!',
    'Thanks for checking in! Everything is going well here, hope the same for you.',
    'Yes, happy to connect on this. Let me know what time works best.',
];

function getWarmupVolume(day) {
    if (day <= 3) return 3;
    if (day <= 7) return 5;
    if (day <= 14) return 10;
    if (day <= 21) return 20;
    return 30;
}

function getRandomTemplate(name) {
    const t = WARMUP_TEMPLATES[Math.floor(Math.random() * WARMUP_TEMPLATES.length)];
    return { subject: t.subject, body: t.body.replace('{{name}}', name) };
}

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

function todayString() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function getWarmupTargets(excludeEmail) {
    const [seedSetting, peerInboxes] = await Promise.all([
        prisma.setting.findUnique({ where: { key: 'warmup_seeds' } }),
        prisma.inbox.findMany({
            where: { status: { in: ['active', 'warming'] } },
            select: { email: true }
        })
    ]);

    let customSeeds = DEFAULT_WARMUP_SEEDS;
    if (seedSetting?.value) {
        try {
            const parsed = JSON.parse(seedSetting.value);
            if (Array.isArray(parsed) && parsed.length > 0) customSeeds = parsed;
        } catch { /* fallback */ }
    }

    const pool = new Set([
        ...peerInboxes.map(i => i.email.toLowerCase()),
        ...customSeeds.map(s => String(s).trim().toLowerCase()).filter(Boolean)
    ]);
    pool.delete(excludeEmail.toLowerCase());
    return [...pool];
}

async function alreadyRanTodayForInbox(inboxId) {
    const today = todayString();
    const existing = await prisma.auditLog.findFirst({
        where: {
            event: 'WARMUP_DAILY_SEND',
            domain: inboxId,
            result: { contains: today }
        }
    });
    return !!existing;
}

async function markRanTodayForInbox(inboxId, sentCount) {
    const today = todayString();
    await prisma.auditLog.create({
        data: {
            event: 'WARMUP_DAILY_SEND',
            domain: inboxId,
            result: `${today}: sent ${sentCount} warmup emails`,
            user: 'warmup-engine'
        }
    });
}

async function sendWarmupEmailsForInbox(inbox) {
    const targetsPool = await getWarmupTargets(inbox.email);
    if (targetsPool.length === 0) {
        console.log('[Warmup] ⚠️  No peer inboxes or seed addresses available.');
        return 0;
    }

    const volume = getWarmupVolume(inbox.warmup_day || 0);
    const count = Math.min(volume, targetsPool.length);

    console.log(`[Warmup] 📬 ${inbox.email} | Day ${inbox.warmup_day} | Sending ${count} warmup emails (pool: ${targetsPool.length})...`);

    const transporter = nodemailer.createTransport({
        host: inbox.smtp_host,
        port: inbox.smtp_port,
        secure: inbox.smtp_port === 465,
        auth: { user: inbox.smtp_user, pass: decrypt(inbox.smtp_pass) },
        tls: { rejectUnauthorized: false }
    });

    const shuffled = [...targetsPool].sort(() => Math.random() - 0.5);
    const targets = shuffled.slice(0, count);
    const domainPart = inbox.domain?.domain_name || inbox.email.split('@')[1];

    let sent = 0;
    for (const to of targets) {
        const tpl = getRandomTemplate(inbox.display_name);
        const warmupMsgId = `<of-warmup.${inbox.id}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@${domainPart}>`;
        try {
            await transporter.sendMail({
                from: { name: inbox.display_name, address: inbox.email },
                replyTo: inbox.email,
                to,
                subject: tpl.subject,
                text: tpl.body,
                messageId: warmupMsgId
            });
            sent++;
            console.log(`[Warmup] ✅ → ${to}`);
            const pause = 30000 + Math.random() * 90000;
            await sleep(pause);
        } catch (err) {
            console.error(`[Warmup] ❌ Failed → ${to}: ${err.message}`);
        }
    }

    const nextDay = (inbox.warmup_day || 0) + 1;
    const nextHealth = Math.min(1.0, (inbox.health_score || 0.1) + 0.04);
    const graduated = nextDay >= 21;

    let rampedLimit = inbox.daily_limit || 5;
    if (inbox.auto_ramp !== false) {
        if (nextDay >= 21 && nextHealth >= 0.85) rampedLimit = Math.max(rampedLimit, 35);
        else if (nextDay >= 14 && nextHealth >= 0.7) rampedLimit = Math.max(rampedLimit, 20);
        else if (nextDay >= 7 && nextHealth >= 0.5) rampedLimit = Math.max(rampedLimit, 10);
        else rampedLimit = Math.min(rampedLimit, 5);
    }

    await prisma.inbox.update({
        where: { id: inbox.id },
        data: {
            warmup_day: nextDay,
            health_score: nextHealth,
            daily_limit: rampedLimit,
            warmup_complete: graduated,
            status: graduated ? 'active' : 'warming'
        }
    });

    if (graduated) {
        await prisma.auditLog.create({
            data: {
                event: 'WARMUP_GRADUATION',
                domain: inbox.email,
                result: 'Inbox warmed over 21 days. Now active for real campaigns.',
                user: 'warmup-engine'
            }
        });
    }

    return sent;
}

/**
 * Peer-to-Peer IMAP Spam-Rescue & Auto-Reply
 */
async function rescueAndReplyWarmupEmails() {
    try {
        const inboxes = await prisma.inbox.findMany({
            where: { status: { in: ['active', 'warming'] }, imap_host: { not: null } }
        });

        for (const inbox of inboxes) {
            if (!inbox.imap_host || !inbox.smtp_user) continue;
            const client = new ImapFlow({
                host: inbox.imap_host,
                port: inbox.imap_port || 993,
                secure: true,
                auth: { user: inbox.smtp_user, pass: decrypt(inbox.smtp_pass) },
                logger: false
            });

            try {
                await client.connect();
                // 1. Rescue from Spam/Junk folders
                const spamFolders = ['Spam', 'Junk', 'INBOX.Spam', 'INBOX.Junk', '[Gmail]/Spam'];
                for (const folder of spamFolders) {
                    try {
                        const lock = await client.getMailboxLock(folder);
                        try {
                            const uids = await client.search({ header: { 'message-id': 'of-warmup.' } });
                            if (uids && uids.length > 0) {
                                await client.messageMove(uids, 'INBOX', { uid: true });
                                await prisma.auditLog.create({
                                    data: {
                                        event: 'WARMUP_SPAM_RESCUE',
                                        domain: inbox.email,
                                        result: `Rescued ${uids.length} warmup email(s) from ${folder} to INBOX`,
                                        user: 'warmup-engine'
                                    }
                                });
                            }
                        } finally {
                            lock.release();
                        }
                    } catch { /* folder may not exist */ }
                }

                // 2. Mark INBOX warmup emails as Seen + Flagged and reply to up to 2 unseen ones
                const inboxLock = await client.getMailboxLock('INBOX');
                try {
                    const unseenWarmupUids = await client.search({ seen: false, header: { 'message-id': 'of-warmup.' } });
                    if (unseenWarmupUids && unseenWarmupUids.length > 0) {
                        const transporter = nodemailer.createTransport({
                            host: inbox.smtp_host,
                            port: inbox.smtp_port,
                            secure: inbox.smtp_port === 465,
                            auth: { user: inbox.smtp_user, pass: decrypt(inbox.smtp_pass) },
                            tls: { rejectUnauthorized: false }
                        });

                        for (const uid of unseenWarmupUids.slice(0, 3)) {
                            const msg = await client.fetchOne(uid, { source: true }, { uid: true });
                            const parsed = await simpleParser(msg.source);
                            const fromAddr = parsed.from?.value?.[0]?.address;
                            await client.messageFlagsAdd(uid, ['\\Seen', '\\Flagged'], { uid: true });

                            if (fromAddr && fromAddr.toLowerCase() !== inbox.email.toLowerCase()) {
                                const replyBody = WARMUP_REPLIES[Math.floor(Math.random() * WARMUP_REPLIES.length)];
                                await transporter.sendMail({
                                    from: { name: inbox.display_name, address: inbox.email },
                                    to: fromAddr,
                                    subject: parsed.subject?.startsWith('Re:') ? parsed.subject : `Re: ${parsed.subject || 'Check-in'}`,
                                    text: replyBody,
                                    ...(parsed.messageId ? { inReplyTo: parsed.messageId, references: parsed.messageId } : {})
                                });
                                await prisma.auditLog.create({
                                    data: {
                                        event: 'WARMUP_REPLY',
                                        domain: inbox.email,
                                        lead: fromAddr,
                                        result: 'Peer warmup auto-reply sent',
                                        user: 'warmup-engine'
                                    }
                                });
                            }
                        }
                    }
                } finally {
                    inboxLock.release();
                }
                await client.logout();
            } catch (err) {
                console.warn(`[Warmup IMAP] ${inbox.email}: ${err.message}`);
            }
        }
    } catch (err) {
        console.error('[Warmup Rescue Error]', err.message);
    }
}

async function runWarmupCycle() {
    try {
        await rescueAndReplyWarmupEmails();

        const warmingInboxes = await prisma.inbox.findMany({
            where: { status: 'warming', warmup_complete: false },
            include: { domain: true }
        });

        if (warmingInboxes.length === 0) {
            console.log('[Warmup] ✅ No inboxes in warmup phase.');
            return;
        }

        let anyRan = false;
        for (const inbox of warmingInboxes) {
            if (inbox.domain?.status !== 'active') {
                console.log(`[Warmup] ⏭️  Skipping ${inbox.email} — domain is ${inbox.domain?.status}`);
                continue;
            }
            const alreadyDone = await alreadyRanTodayForInbox(inbox.id);
            if (alreadyDone) {
                console.log(`[Warmup] ⏩ ${inbox.email} — already warmed up today. Skipping.`);
                continue;
            }
            const sent = await sendWarmupEmailsForInbox(inbox);
            if (sent > 0) {
                await markRanTodayForInbox(inbox.id, sent);
                anyRan = true;
            }
        }
        if (anyRan) console.log('[Warmup] ✅ Warmup cycle complete for today.');
    } catch (err) {
        console.error('[Warmup] ❌ Error:', err.message);
    }
}

if (require.main === module) {
    console.log('[Warmup] 🔥 P2P Warmup Engine started...');
    runWarmupCycle();
    cron.schedule('1 0 * * *', () => {
        console.log('[Warmup] 🌅 New day detected — triggering warmup cycle...');
        runWarmupCycle();
    });
    cron.schedule('*/30 * * * *', () => {
        rescueAndReplyWarmupEmails();
    });
}

module.exports = { runWarmupCycle, rescueAndReplyWarmupEmails, getWarmupVolume, WARMUP_SEEDS: DEFAULT_WARMUP_SEEDS };
