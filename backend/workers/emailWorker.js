const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
const { ImapFlow } = require('imapflow');
const MailComposer = require('nodemailer/lib/mail-composer');
const { decrypt } = require('../security');
const { getPrisma } = require('../utils/db');
const { createQueue, createWorker } = require('../utils/desktopQueue');
const { updateDomainStats, updateInboxStats } = require('../utils/deliverability');
const { dispatchWebhook } = require('../utils/webhooks');

dotenv.config({ path: '../.env', override: true });

const prisma = getPrisma();
const emailQueue = createQueue('email-send');


// Helper: Variable Substitution (standard fields + lead.custom_fields)
const substituteVariables = (text, lead, inbox) => {
    const custom = typeof lead.custom_fields === 'object' && lead.custom_fields ? lead.custom_fields : {};
    const vars = {
        ...custom,
        first_name: lead.first_name || 'there',
        last_name: lead.last_name || '',
        company: lead.company || 'your company',
        website: lead.website || '',
        city: lead.city || 'your area',
        industry: lead.industry || 'your industry',
        sender_name: inbox.display_name
    };

    return text.replace(/\{\{(\w+)\}\}/g, (match, key) => {
        return vars[key] !== undefined && vars[key] !== null && vars[key] !== '' ? String(vars[key]) : match;
    });
};

const { processSpintax, getHumanDelay } = require('../utils/engine-vitals');

const sendWorker = createWorker('email-send', async (job) => {
    const { leadId, inboxId, stepId } = job.data;

    console.log(`[MESH-WORKER] Processing Lead: ${leadId} | Executing Instantly`);


    try {
        // --- PHASE 1: MESH-LOCKING & PRE-FLIGHT ---
        const [lead, inbox, step, dbSettings, campaign] = await Promise.all([
            prisma.lead.findUnique({ where: { id: leadId } }),
            prisma.inbox.findUnique({ where: { id: inboxId }, include: { domain: true } }),
            prisma.sequenceStep.findUnique({ where: { id: stepId } }),
            prisma.setting.findUnique({ where: { key: 'global_settings' } }),
            prisma.campaign.findUnique({ where: { id: job.data.campaignId } })
        ]);

        if (!lead || !inbox || !step || !campaign) throw new Error('Missing infrastructure data (Lead/Inbox/Step/Campaign)');

        // Respect campaign pause/draft/suppressed state
        if (campaign.status !== 'active') {
            await prisma.lead.update({
                where: { id: lead.id },
                data: { status: (lead.sequence_step || 0) > 0 ? 'sent' : 'pending' }
            });
            return { skipped: true, reason: `campaign_${campaign.status}` };
        }
        if (lead.suppressed) {
            return { skipped: true, reason: 'lead_suppressed' };
        }

        // Global DNC (Do-Not-Contact) Check
        const dncSetting = await prisma.setting.findUnique({ where: { key: 'dnc_list' } });
        if (dncSetting?.value) {
            try {
                const dncList = JSON.parse(dncSetting.value);
                const leadEmail = lead.email.toLowerCase();
                const leadDomain = leadEmail.split('@')[1] || '';
                const matchedDnc = dncList.some(rule => {
                    const r = String(rule).toLowerCase().trim();
                    if (!r) return false;
                    if (r.startsWith('@')) return leadDomain === r.slice(1);
                    if (!r.includes('@')) return leadDomain === r;
                    return leadEmail === r;
                });
                if (matchedDnc) {
                    await prisma.lead.update({
                        where: { id: lead.id },
                        data: { suppressed: true, suppression_reason: 'global_dnc', status: 'opted_out' }
                    });
                    return { skipped: true, reason: 'global_dnc' };
                }
            } catch { /* ignore */ }
        }

        let settings = {};
        if (dbSettings && dbSettings.value) {
            settings = JSON.parse(dbSettings.value);
        }

        // 🕸️ Prevent Double-Sends at Mesh Scale
        if (lead.status === 'sent' && lead.sequence_step === step.step) {
            console.log(`🕸️ MESH-GUARD: Lead ${lead.email} already successfully processed for step ${step.step}. Skipping.`);
            return { skipped: true, reason: 'already_sent' };
        }

        // 🔒 Lock Lead into Phase 2
        await prisma.lead.update({
            where: { id: lead.id },
            data: { status: 'processing', last_contacted: new Date() }
        });

        // Enforcement 1: Daily Limit Check
        if (inbox.sent_today >= inbox.daily_limit) {
            throw new Error(`Daily limit reached for inbox: ${inbox.email}`);
        }

        // Enforcement 2: Domain Spam-Trap Protection
        // ... (rest of the logic including sendMail and Phase 3 atomic commit)
        // Enforcement 2: Domain Spam-Trap Protection (AUTOLOCK)
        if (inbox.domain.status === 'autolocked' || inbox.domain.status === 'paused') {
            console.warn(`⚠️ Domain ${inbox.domain.domain_name} is LOCKED. Triage required.`);

            // Triage: Try to find another active inbox from the same campaign
            if (campaign && campaign.inbox_pool.length > 1) {
                const otherInboxes = await prisma.inbox.findMany({
                    where: {
                        id: { in: campaign.inbox_pool.filter(id => id !== inboxId) },
                        status: 'active',
                        domain: { status: 'active' }
                    }
                });

                if (otherInboxes.length > 0) {
                    const fallback = otherInboxes[0];
                    console.log(`♻️ Retriaging Lead ${lead.email} to healthy inbox: ${fallback.email}`);

                    await emailQueue.add(`triage-${lead.id}`, {
                        leadId, inboxId: fallback.id, stepId, campaignId: campaign.id
                    }, { delay: 5000 }); // Short delay for triage
                    return { triaged: true };
                }
            }
            throw new Error(`Domain ${inbox.domain.domain_name} is locked and no healthy fallbacks available.`);
        }

        // Create Transporter
        // CRITICAL: Use inbox.email as smtp_user, NOT a shared account.
        // Sending from 'ahmad@azodesk.com' but authenticating as 'founder@azodesk.com'
        // is a From/Auth identity mismatch — major spam trigger on all providers.
        const transporter = nodemailer.createTransport({
            host: inbox.smtp_host,
            port: inbox.smtp_port,
            secure: inbox.smtp_port === 465, // true for port 465 (SMTPS)
            auth: {
                user: inbox.smtp_user, // Must match the From: address
                pass: decrypt(inbox.smtp_pass)
            },
            tls: {
                rejectUnauthorized: false // Hostinger uses self-signed certs
            }
        });

        // Step 1: Genetic Variant Selection (A/B/Z testing)
        let finalSubject = step.subject;
        let finalBody = step.body;
        let selectedVariantId = 'primary';

        if (step.variants && step.variants.length > 0) {
            const variants = step.variants;
            const totalSends = variants.reduce((acc, v) => acc + (v.sends || 0), 0);
            const minThreshold = step.winner_min_sends || 100;
            let winnerId = null;

            if (step.auto_winner !== false && totalSends >= minThreshold) {
                let bestRate = -1;
                for (const v of variants) {
                    const rate = (v.sends || 0) > 0 ? (v.replies || 0) / v.sends : 0;
                    if (rate > bestRate) { bestRate = rate; winnerId = v.id; }
                }
            }

            let totalWeight = 0;
            const scoring = variants.map(v => {
                const weight = winnerId ? (v.id === winnerId ? 0.85 : 0.15 / Math.max(1, variants.length - 1)) : (v.weight || 0.1);
                totalWeight += weight;
                return { ...v, weight };
            });

            let random = Math.random() * totalWeight;
            for (const v of scoring) {
                if (random < v.weight) {
                    finalSubject = v.subject;
                    finalBody = v.body;
                    selectedVariantId = v.id;
                    break;
                }
                random -= v.weight;
            }
        }

        const subject = processSpintax(substituteVariables(finalSubject, lead, inbox));
        let body = processSpintax(substituteVariables(finalBody, lead, inbox));
        if (inbox.signature && inbox.signature.trim()) {
            body += `\n\n${inbox.signature.trim()}`;
        }


        const defaultTrackingBase = settings.app_url || process.env.APP_URL || 'http://localhost:5555';
        const isGhost = !!(inbox.domain.tracking_verified && inbox.domain.tracking_domain);
        const trackingBase = isGhost
            ? `http://${inbox.domain.tracking_domain}`
            : defaultTrackingBase;

        // ONLY INJECT TRACKING LINKS/PIXELS If it's safe, enabled, and NOT plain-text-only!
        const isSpammyLocalhost = trackingBase.includes('localhost');
        const isPlainTextOnly = !!campaign.plain_text_only;
        const trackOpens = !isPlainTextOnly && (campaign.track_opens !== false) && (settings.tracking_pixel || isGhost) && !isSpammyLocalhost;
        const trackClicks = !isPlainTextOnly && (campaign.track_clicks !== false) && (settings.tracking_pixel || isGhost) && !isSpammyLocalhost;

        if (trackClicks) {
            const linkRegex = /href="(https?:\/\/[^"]+)"/g;
            const matches = [...body.matchAll(linkRegex)];
            for (const match of matches) {
                const originalUrl = match[1];
                if (originalUrl.includes(trackingBase) || originalUrl.includes('/unsubscribe/')) continue;

                const linkRecord = await prisma.link.create({
                    data: { leadId: lead.id, url: originalUrl }
                });

                const shortPath = isGhost ? `l/${linkRecord.id}` : `trk/clk/${linkRecord.id}`;
                body = body.replace(`href="${originalUrl}"`, `href="${trackingBase}/${shortPath}"`);
            }
        }

        if (trackOpens) {
            const pixelPath = isGhost ? `p/${lead.id}.png` : `trk/opn/${lead.id}.png`;
            const pixelUrl = `${trackingBase}/${pixelPath}`;
            body += `\n\n<img src="${pixelUrl}" width="1" height="1" style="display:none" />`;
        }

        // --- PHASE 2: TRANSMISSION ---
        const customMessageId = `<${lead.id}.${Date.now()}.${Math.random().toString(36).substring(2, 8)}@${inbox.domain.domain_name}>`;

        // Build clean plain-text version (strip HTML tags for proper MIME multipart)
        const plainText = body
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/p>/gi, '\n\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&nbsp;/g, ' ')
            .trim();

        const mailOptions = {
            from: {
                name: inbox.display_name || inbox.email.split('@')[0],
                address: inbox.email
            },
            replyTo: {
                name: inbox.display_name || inbox.email.split('@')[0],
                address: inbox.email
            },
            to: lead.email,
            subject: subject,
            ...(isPlainTextOnly ? {} : { html: body.replace(/\n/g, '<br>') }),
            text: plainText,
            messageId: customMessageId,
            ...(lead.last_message_id ? {
                inReplyTo: lead.last_message_id,
                references: lead.last_message_id
            } : {}),
            headers: {
                'List-Unsubscribe': `<${defaultTrackingBase}/unsubscribe/${lead.id}>, <mailto:${inbox.email}?subject=Unsubscribe>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
            }
        };

        const info = await transporter.sendMail(mailOptions);

        console.log(`✅ Transmission Success [Variant: ${selectedVariantId}]: ${info.messageId} | From: ${inbox.display_name} <${inbox.email}>`);

        // 📥 IMAP INJECTION (Sync to "Sent" folder for Hostinger / generic IMAP)
        if (inbox.imap_host && inbox.smtp_user) {
            try {
                const mail = new MailComposer(mailOptions);
                const compiled = await mail.compile().build();
                const rawMessage = compiled.toString('utf-8');

                const client = new ImapFlow({
                    host: inbox.imap_host,
                    port: inbox.imap_port,
                    secure: true,
                    auth: { user: inbox.smtp_user, pass: decrypt(inbox.smtp_pass) },
                    logger: false
                });

                await client.connect();
                // Try to infer and append to the provider's valid sent folder
                const candidateFolders = ['Sent', 'Sent Mail', 'Sent Items', '"Sent Items"', 'INBOX.Sent', '[Gmail]/Sent Mail'];
                for (const folder of candidateFolders) {
                    try {
                        await client.append(folder, rawMessage, ['\\Seen']);
                        break;
                    } catch (e) {
                        // ignore and try next folder format
                    }
                }
                await client.logout();
            } catch (err) {
                console.log(`⚠️ IMAP Sync Warning for ${inbox.email}: Could not append to Sent folder. (${err.message})`);
            }
        }

        // --- PHASE 3: ATOMIC COMMIT ---
        const updatedVariants = (step.variants || []).map(v =>
            v.id === selectedVariantId ? { ...v, sends: (v.sends || 0) + 1 } : v
        );

        const transactionOps = [
            prisma.lead.update({
                where: { id: lead.id },
                data: { status: 'sent', sequence_step: step.step, variant_id: selectedVariantId, last_contacted: new Date(), last_message_id: customMessageId }
            }),
            prisma.sequenceStep.update({
                where: { id: step.id },
                data: {
                    sends: { increment: 1 },
                    variants: updatedVariants
                }
            }),
            prisma.inbox.update({
                where: { id: inbox.id },
                data: { sent_today: { increment: 1 } }
            }),
            prisma.domain.update({
                where: { id: inbox.domainId },
                data: { emails_today: { increment: 1 } }
            }),
            prisma.auditLog.create({
                data: {
                    event: 'SEND',
                    lead: lead.email,
                    domain: inbox.domain.domain_name,
                    result: 'success',
                    user: 'system'
                }
            }),
            prisma.emailMessage.create({
                data: {
                    messageId: customMessageId,
                    inReplyTo: lead.last_message_id || null,
                    direction: 'outbound',
                    fromEmail: inbox.email,
                    toEmail: lead.email,
                    subject: subject,
                    bodyText: plainText,
                    bodyHtml: mailOptions.html,
                    inboxId: inbox.id,
                    leadId: lead.id,
                    campaignId: campaign.id,
                    variantId: selectedVariantId,
                    isRead: true
                }
            })
        ];

        // Update deliverability stats
        await updateDomainStats(inbox.domainId, 'delivered');
        await updateInboxStats(inbox.id, 'sent');

        // Ensure Campaign total is properly incremented
        if (lead.campaignId) {
            transactionOps.push(prisma.campaign.update({
                where: { id: lead.campaignId },
                data: { sent: { increment: 1 }, sent_today: { increment: 1 } }
            }));
        }

        await prisma.$transaction(transactionOps);

        dispatchWebhook('email.sent', {
            leadId: lead.id,
            email: lead.email,
            campaignId: campaign.id,
            step: step.step,
            inbox: inbox.email,
            messageId: customMessageId
        });

        return { success: true, messageId: info.messageId };

    } catch (error) {
        console.error(`❌ Worker Error: ${error.message}`);
        const errMsg = error.message.toLowerCase();

        const inbox = await prisma.inbox.findUnique({ where: { id: job.data.inboxId }, include: { domain: true } });
        const lead = await prisma.lead.findUnique({ where: { id: job.data.leadId } });

        // 🛡️ SHIELD: REPUTATION SELF-HEALING ENGINE 🛡️
        const isSpam = errMsg.includes('spam') || errMsg.includes('blocked') || errMsg.includes('blacklisted');
        const isLimit = errMsg.includes('limit') || errMsg.includes('rate') || errMsg.includes('exceeded');
        const isAuth = errMsg.includes('auth') || errMsg.includes('credentials') || errMsg.includes('password');

        if (inbox && (isSpam || isLimit || isAuth)) {
            let penalty = 0;
            let logMsg = 'Shield Detection: ';

            if (isSpam) { penalty = 15; logMsg += 'SPAM BLOCK DETECTED. Critical Penalty.'; }
            else if (isLimit) { penalty = 5; logMsg += 'RATE LIMIT TRIGGERED.'; }
            else if (isAuth) { penalty = 10; logMsg += 'AUTH FAILURE.'; }

            const newRep = Math.max(0, inbox.domain.reputation_score - penalty);
            const shouldLock = newRep < 60;

            console.warn(`🛡️ Shield Penalty for ${inbox.domain.domain_name}: -${penalty} rep. New Rep: ${newRep}`);

            await prisma.$transaction([
                prisma.domain.update({
                    where: { id: inbox.domainId },
                    data: {
                        reputation_score: newRep,
                        status: shouldLock ? 'autolocked' : inbox.domain.status,
                        spam_rate: isSpam ? { increment: 0.1 } : undefined
                    }
                }),
                prisma.auditLog.create({
                    data: {
                        event: shouldLock ? 'DOMAIN_QUARANTINE' : 'SHIELD_WARNING',
                        domain: inbox.domain.domain_name,
                        result: `${logMsg} Current Rep: ${newRep}. ${shouldLock ? 'LOCKING INFRASTRUCTURE.' : 'Degraded state.'}`,
                        user: 'shield-ai'
                    }
                })
            ]);

            if (lead && lead.campaignId) {
                const campaign = await prisma.campaign.findUnique({ where: { id: lead.campaignId } });
                const candidates = await prisma.inbox.findMany({
                    where: {
                        id: { in: campaign.inbox_pool },
                        status: 'active',
                        domain: { status: 'active', reputation_score: { gte: 60 } }
                    }
                });

                if (candidates.length > 0) {
                    const fallback = candidates[Math.floor(Math.random() * candidates.length)];
                    console.log(`♻️ Shield Triage: Rerouting lead ${lead.email} to healthy inbox ${fallback.email}`);
                    await emailQueue.add(`shield-triage-${lead.id}`, { ...job.data, inboxId: fallback.id }, { delay: 15000 });
                    return { triaged: true, shield_active: true };
                }
            }
        }

        if (error.responseCode && error.responseCode >= 500) {
            console.error(`🛡️ BOUNCE DETECTED for ${job.data.leadId}`);
            if (lead) {
                await prisma.$transaction([
                    prisma.lead.update({ where: { id: lead.id }, data: { status: 'bounced', suppressed: true, suppression_reason: 'bounce' } }),
                    prisma.campaign.update({ where: { id: lead.campaignId }, data: { bounced: { increment: 1 } } }),
                    prisma.auditLog.create({
                        data: {
                            event: 'BOUNCE',
                            lead: lead.email,
                            domain: inbox ? inbox.domain.domain_name : 'unknown',
                            result: error.message,
                            user: 'system'
                        }
                    })
                ]);
                dispatchWebhook('email.bounced', {
                    leadId: lead.id,
                    email: lead.email,
                    campaignId: lead.campaignId,
                    reason: error.message
                });
            }
            return { bounced: true };
        }

        throw error;
    }
}, {
    connection: redisConnection,
    concurrency: parseInt(process.env.QUEUE_CONCURRENCY || '5'),
    limiter: {
        max: 10,
        duration: 1000
    }
});

sendWorker.on('failed', (job, err) => {
    console.error(`❌ Job ${job.id} permanently failed:`, err.message);
});

sendWorker.on('completed', (job) => {
    console.log(`✅ Job ${job.id} completed successfully`);
});

console.log('🚀 Email Send Worker Started - Ready to process emails');

// Global error handlers
process.on('uncaughtException', (err) => {
    console.error('❌ Email Worker Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Email Worker Unhandled Rejection:', reason);
});
