const crypto = require('crypto');
const { getPrisma } = require('./db');

const prisma = getPrisma();

/**
 * Dispatches outbound HMAC-SHA256 signed webhooks for subscribed events.
 * Events: email.sent, email.bounced, email.replied, lead.opt_out, campaign.started, campaign.paused
 */
async function dispatchWebhook(event, payload = {}) {
    try {
        const webhooks = await prisma.webhook.findMany({
            where: { active: true }
        });

        const matching = webhooks.filter(
            (w) => Array.isArray(w.events) && (w.events.includes(event) || w.events.includes('*'))
        );

        if (matching.length === 0) return;

        const body = JSON.stringify({
            event,
            timestamp: new Date().toISOString(),
            data: payload,
        });

        await Promise.allSettled(
            matching.map(async (wh) => {
                const signature = crypto
                    .createHmac('sha256', wh.secret || '')
                    .update(body)
                    .digest('hex');

                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 5000);
                try {
                    const res = await fetch(wh.url, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-OutreachForge-Event': event,
                            'X-OutreachForge-Signature': `sha256=${signature}`,
                        },
                        body,
                        signal: controller.signal,
                    });
                    if (!res.ok) {
                        console.warn(`[Webhook] ${wh.url} responded ${res.status} for ${event}`);
                    }
                } catch (err) {
                    console.warn(`[Webhook] Delivery failed to ${wh.url}: ${err.message}`);
                } finally {
                    clearTimeout(timer);
                }
            })
        );
    } catch (err) {
        console.error('[Webhook Dispatcher Error]', err.message);
    }
}

module.exports = { dispatchWebhook };
