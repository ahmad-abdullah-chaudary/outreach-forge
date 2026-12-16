const { ImapFlow } = require('imapflow');
const { getPrisma } = require('../utils/db');
const dotenv = require('dotenv');
const { decrypt } = require('../security');
const { dispatchWebhook } = require('../utils/webhooks');
const { triggerSubsequencesForLead } = require('../utils/subsequences');
const { isOutOfOffice, extractOooReturnDate } = require('../utils/oooParser');
const { callAI } = require('../utils/aiClient');

dotenv.config({ path: '../.env', override: true });
const prisma = getPrisma();

const activeMonitors = new Map();

async function startMonitor(inbox) {
    if (activeMonitors.has(inbox.id)) return;

    console.log(`[IMAP] Starting monitor for ${inbox.email}`);

    const client = new ImapFlow({
        host: inbox.imap_host || 'imap.gmail.com',
        port: inbox.imap_port || 993,
        secure: true,
        auth: {
            user: inbox.smtp_user,
            pass: decrypt(inbox.smtp_pass)
        }
    });

    try {
        await client.connect();

        // Select INBOX
        const lock = await client.getMailboxLock('INBOX');
        try {
            console.log(`[IMAP] Logged in and IDLE active on ${inbox.email}`);

            const { simpleParser } = require('mailparser');
            const { analyzeSentimentSmart } = require('../utils/engine-vitals');

            // Listen for new messages
            client.on('exists', async (data) => {
                console.log(`[IMAP] New email detected in ${inbox.email} (count: ${data.count})`);

                // Fetch latest message source for parsing
                const message = await client.fetchOne(client.mailbox.exists, {
                    source: true,
                    envelope: true
                });

                const parsed = await simpleParser(message.source);
                const content = (parsed.text || "") + " " + (parsed.subject || "");
                const fromEmail = message.envelope.from[0].address;

                console.log(`[IMAP] Checking reply from ${fromEmail} | Sentiment check...`);

                // Match with a Lead in an active campaign
                const lead = await prisma.lead.findFirst({
                    where: {
                        email: fromEmail,
                        status: 'sent'
                    },
                    include: { campaign: true }
                });

                if (lead) {
                    const oooDetected = isOutOfOffice(content);
                    const sentiment = oooDetected ? 'ooo' : await analyzeSentimentSmart(content);
                    console.log(`🎯 MATCH! Lead ${fromEmail} replied. Content Analysis: ${sentiment}`);

                    const currentStep = await prisma.sequenceStep.findFirst({
                        where: { sequenceId: lead.campaign.sequenceId, step: lead.sequence_step }
                    });

                    let oooResumeAt = null;
                    if (oooDetected) {
                        oooResumeAt = await extractOooReturnDate(content);
                        console.log(`📅 OOO RESCHEDULE: ${fromEmail} paused until ${oooResumeAt.toISOString()}`);
                    }

                    // 1. Prepare updates based on sentiment
                    const updates = {
                        status: oooDetected ? 'ooo_paused' : 'replied',
                        category: sentiment,
                        ...(oooResumeAt ? { ooo_resume_at: oooResumeAt } : {}),
                        ...(sentiment === 'interested' ? { pipeline_stage: 'interested' } : {}),
                        ...(parsed.messageId ? { last_message_id: parsed.messageId } : {})
                    };

                    // 🛡️ UNBANNABLE LOGIC: Auto-suppress opt-outs immediately
                    if (sentiment === 'opt_out') {
                        updates.suppressed = true;
                        updates.suppression_reason = 'OPTOUT_REPLY';
                        console.log(`🛡️ AUTO-SUPPRESS: ${fromEmail} has opted out via reply.`);
                    }

                    const updatedVariants = (currentStep?.variants || []).map(v =>
                        v.id === lead.variant_id ? { ...v, replies: (v.replies || 0) + 1 } : v
                    );

                    await prisma.$transaction([
                        prisma.lead.update({
                            where: { id: lead.id },
                            data: updates
                        }),
                        prisma.campaign.update({
                            where: { id: lead.campaignId },
                            data: { replied: { increment: 1 } }
                        }),
                        prisma.inbox.update({
                            where: { id: inbox.id },
                            data: { replied: { increment: 1 } }
                        }),
                        ...(currentStep ? [
                            prisma.sequenceStep.update({
                                where: { id: currentStep.id },
                                data: {
                                    replies: { increment: 1 },
                                    variants: updatedVariants
                                }
                            })
                        ] : []),
                        prisma.sentimentLog.create({
                            data: {
                                leadId: lead.id,
                                text: content.substring(0, 1000), // Protect DB from giant signatures
                                category: sentiment
                            }
                        }),
                        prisma.emailMessage.create({
                            data: {
                                messageId: parsed.messageId || null,
                                inReplyTo: parsed.inReplyTo || null,
                                direction: 'inbound',
                                fromEmail: fromEmail,
                                toEmail: inbox.email,
                                subject: parsed.subject || 'Re:',
                                bodyText: (parsed.text || content || '').substring(0, 20000),
                                bodyHtml: typeof parsed.html === 'string' ? parsed.html.substring(0, 50000) : null,
                                inboxId: inbox.id,
                                leadId: lead.id,
                                campaignId: lead.campaignId,
                                isRead: false
                            }
                        }),
                        prisma.auditLog.create({
                            data: {
                                event: 'REPLY_DETECTED',
                                domain: inbox.email,
                                lead: fromEmail,
                                result: `Sentiment: ${sentiment} | Step: ${lead.sequence_step}`,
                                user: 'system'
                            }
                        })
                    ]);

                    dispatchWebhook('email.replied', {
                        leadId: lead.id,
                        email: fromEmail,
                        campaignId: lead.campaignId,
                        inbox: inbox.email,
                        sentiment,
                        step: lead.sequence_step
                    });

                    if (sentiment === 'opt_out') {
                        dispatchWebhook('lead.opt_out', {
                            leadId: lead.id,
                            email: fromEmail,
                            campaignId: lead.campaignId,
                            reason: 'OPTOUT_REPLY'
                        });
                    } else {
                        await triggerSubsequencesForLead(lead.id, sentiment);
                    }

                    // AI Autopilot SDR Queue: Draft tailored reply for Interested or Neutral/Question threads
                    if (!oooDetected && (sentiment === 'interested' || sentiment === 'neutral')) {
                        try {
                            const dbSet = await prisma.setting.findUnique({ where: { key: 'global_settings' } });
                            const gs = dbSet?.value ? JSON.parse(dbSet.value) : {};
                            const bookingHint = gs.booking_url ? `\nInclude this calendar booking link naturally if they are open to a call: ${gs.booking_url}` : '';
                            const draftBody = await callAI(
                                'You are a concise, helpful B2B SDR. Write a short, warm, human reply (3-5 sentences, no placeholders).',
                                `Prospect: ${lead.first_name || ''} ${lead.last_name || ''} (${lead.company || lead.email})\nIntent: ${sentiment}\nTheir reply:\n${content.slice(0, 1200)}${bookingHint}`,
                                { temperature: 0.5, maxTokens: 300 }
                            );
                            if (draftBody && draftBody.trim()) {
                                const subj = parsed.subject?.toLowerCase().startsWith('re:') ? parsed.subject : `Re: ${parsed.subject || 'Following up'}`;
                                await prisma.aiDraft.create({
                                    data: {
                                        leadId: lead.id,
                                        inboxId: inbox.id,
                                        subject: subj,
                                        body: draftBody.trim(),
                                        intent: sentiment,
                                        confidence: sentiment === 'interested' ? 0.92 : 0.80,
                                        status: 'pending'
                                    }
                                });
                            }
                        } catch { /* BYOK AI optional */ }
                    }

                    // Stop on Domain / Company Reply: pause remaining prospects at the same company domain
                    if (lead.campaign?.stop_on_company_reply !== false && lead.campaignId) {
                        const companyDomain = (fromEmail.split('@')[1] || '').toLowerCase();
                        const freeProviders = new Set(['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com']);
                        if (companyDomain && !freeProviders.has(companyDomain)) {
                            const pausedRes = await prisma.lead.updateMany({
                                where: {
                                    campaignId: lead.campaignId,
                                    id: { not: lead.id },
                                    email: { endsWith: `@${companyDomain}`, mode: 'insensitive' },
                                    status: { in: ['pending', 'queued', 'sent'] },
                                    suppressed: false
                                },
                                data: { suppressed: true, suppression_reason: `company_reply_${companyDomain}` }
                            });
                            if (pausedRes.count > 0) {
                                console.log(`🏢 COMPANY-STOP: Paused ${pausedRes.count} colleague(s) at @${companyDomain}`);
                            }
                        }
                    }
                }
            });


            activeMonitors.set(inbox.id, client);
        } finally {
            lock.release();
        }
    } catch (err) {
        console.error(`[IMAP] Error on ${inbox.email}: ${err.message}`);
        setTimeout(() => startMonitor(inbox), 30000); // Retry after 30s
    }
}

async function init() {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('💬 REPLY MONITOR WORKER: ONLINE');
    console.log(`📡 Time: ${new Date().toLocaleString()}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('[Info] Synchronizing with database...');

    const runSync = async () => {
        try {
            const inboxes = await prisma.inbox.findMany({
                where: { status: 'active' }
            });

            let monitoredCount = 0;
            for (const inbox of inboxes) {
                if (inbox.imap_host && !activeMonitors.has(inbox.id)) {
                    startMonitor(inbox);
                    monitoredCount++;
                }
            }

            if (monitoredCount > 0) {
                console.log(`[Sync] Attached ${monitoredCount} new email monitors.`);
            }

            // Cleanup dead monitors if needed
            for (const [id, client] of activeMonitors) {
                const stillActive = inboxes.find(i => i.id === id);
                if (!stillActive) {
                    console.log(`[IMAP] Stopping monitor for inbox ${id} (no longer active)`);
                    try { await client.logout(); } catch (e) { }
                    activeMonitors.delete(id);
                }
            }

        } catch (err) {
            console.error('[Sync Error]', err.message);
        }
    };

    // Initial sync
    await runSync();

    // Keep process alive and poll for new inboxes every 60 seconds
    setInterval(runSync, 60000);
    console.log('[Status] Idle & Watching for new active identities...');
}

// Global error handlers
process.on('uncaughtException', (err) => {
    console.error('❌ Reply Monitor Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Reply Monitor Unhandled Rejection:', reason);
});

init();

