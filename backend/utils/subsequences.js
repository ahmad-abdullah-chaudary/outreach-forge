const { getPrisma } = require('./db');
const prisma = getPrisma();

/**
 * Checks if any active subsequence campaign matches the lead's parent campaign and trigger status.
 * If matched, enrolls (or moves) the lead to step 0 of the subsequence so cronWorker picks it up.
 */
async function triggerSubsequencesForLead(leadId, triggerValue) {
    if (!leadId || !triggerValue) return { enrolled: false };
    try {
        const lead = await prisma.lead.findUnique({ where: { id: leadId } });
        if (!lead || lead.suppressed || !lead.campaignId) return { enrolled: false };

        const normalized = String(triggerValue).toLowerCase().trim();
        const subsequences = await prisma.campaign.findMany({
            where: {
                is_subsequence: true,
                status: 'active',
                OR: [
                    { parent_campaign_id: lead.campaignId },
                    { parent_campaign_id: null },
                    { parent_campaign_id: '' }
                ]
            }
        });

        const match = subsequences.find(s => (s.trigger_status || '').toLowerCase().trim() === normalized);
        if (!match || match.id === lead.campaignId) return { enrolled: false };

        await prisma.$transaction([
            prisma.lead.update({
                where: { id: lead.id },
                data: {
                    campaignId: match.id,
                    sequence_step: 0,
                    status: 'pending',
                    last_contacted: null
                }
            }),
            prisma.auditLog.create({
                data: {
                    event: 'SUBSEQUENCE_ENROLLED',
                    lead: lead.email,
                    result: `Enrolled into subsequence "${match.name}" (trigger: ${normalized})`,
                    user: 'system'
                }
            })
        ]);

        return { enrolled: true, subsequenceId: match.id, subsequenceName: match.name };
    } catch (e) {
        console.error('[Subsequence Error]', e.message);
        return { enrolled: false, error: e.message };
    }
}

module.exports = { triggerSubsequencesForLead };
