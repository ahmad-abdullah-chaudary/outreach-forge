const { getPrisma } = require('./db');
const cron = require('node-cron');

const prisma = getPrisma();

const DELIVERABILITY_WEIGHTS = {
    DOMAIN_REPUTATION: 0.40,
    INBOX_REPUTATION: 0.25,
    ENGAGEMENT: 0.20,
    SENDING_PATTERN: 0.10,
    CONTENT: 0.05
};

const BOUNCE_THRESHOLDS = {
    HARD: 0.03,
    SOFT: 0.05,
    TOTAL: 0.05
};

const SPAM_THRESHOLD = 0.003;

function calculateInboxScore(inbox, domain) {
    const domainScore = domain.reputation_score || 0;
    const inboxScore = inbox.reputation_score || 0.5;
    const healthScore = inbox.health_score || 0;
    const warmupBonus = inbox.warmup_complete ? 0.1 : -0.2;
    const statusPenalty = inbox.status === 'active' ? 0 : -0.5;

    const domainComponent = domainScore * DELIVERABILITY_WEIGHTS.DOMAIN_REPUTATION;
    const inboxComponent = (inboxScore * 0.5 + healthScore * 0.5 + warmupBonus) * DELIVERABILITY_WEIGHTS.INBOX_REPUTATION;

    return Math.max(0, Math.min(1, domainComponent + inboxComponent + statusPenalty));
}

function shouldPauseDomain(domain) {
    if (domain.status === 'retired') return true;
    if (domain.status === 'autolocked') return true;

    const bounceRate = domain.bounce_rate || 0;
    const spamRate = domain.spam_rate || 0;

    if (bounceRate >= BOUNCE_THRESHOLDS.TOTAL) {
        console.log(`[Deliverability] Domain ${domain.domain_name} paused: bounce rate ${bounceRate}% exceeds ${BOUNCE_THRESHOLDS.TOTAL}%`);
        return true;
    }

    if (spamRate >= SPAM_THRESHOLD) {
        console.log(`[Deliverability] Domain ${domain.domain_name} paused: spam rate ${spamRate}% exceeds ${SPAM_THRESHOLD}%`);
        return true;
    }

    return false;
}

function selectBestInboxes(campaign, availableInboxes) {
    if (availableInboxes.length === 0) return [];

    // Calculate scores for all inboxes (synchronous)
    const results = availableInboxes.map(inbox => {
        const score = calculateInboxScore(inbox, inbox.domain);
        return { inbox, score };
    });

    // Sort by score (highest first)
    results.sort((a, b) => b.score - a.score);

    const selected = [];
    const usedDomains = new Set();

    // Diversity filter: limit per domain unless we need more to fill the pool
    for (const { inbox, score } of results) {
        if (!usedDomains.has(inbox.domainId) || selected.length < 3) {
            selected.push(inbox);
            usedDomains.add(inbox.domainId);
        }
    }

    // Return the best ones up to the size of the inbox pool
    const poolSize = campaign.inbox_pool?.length || selected.length;
    return selected.slice(0, Math.max(1, poolSize));
}

async function getDomainPool(campaign) {
    const campaignDomainIds = campaign.domain_pool || [];

    if (campaignDomainIds.length === 0) {
        return await prisma.domain.findMany({
            where: {
                status: 'active',
                NOT: { reputation_score: { lt: 0.3 } }
            },
            include: { inboxes: true }
        });
    }

    return await prisma.domain.findMany({
        where: {
            id: { in: campaignDomainIds },
            status: 'active'
        },
        include: { inboxes: true }
    });
}

async function getEligibleInboxes(campaign) {
    const campaignInboxIds = campaign.inbox_pool || [];
    const campaignDomainIds = campaign.domain_pool || [];

    let inboxWhere = {
        status: 'active'
        // warmup_complete is NOT required — manually activated inboxes must be allowed
    };

    if (campaignInboxIds.length > 0) {
        inboxWhere.id = { in: campaignInboxIds };
    }

    const inboxes = await prisma.inbox.findMany({
        where: {
            ...inboxWhere,
            domain: {
                status: 'active'
            }
        },
        include: {
            domain: true
        }
    });

    const eligibleInboxes = inboxes.filter(inbox => {
        if (!inbox.domain) return false;
        const domain = inbox.domain;
        return !shouldPauseDomain(domain) && inbox.sent_today < inbox.daily_limit;
    });

    return selectBestInboxes(campaign, eligibleInboxes);
}

function calculateHumanDelay(settings) {
    const minDelay = parseInt(settings.inter_email_delay_min || 30);
    const maxDelay = parseInt(settings.inter_email_delay_max || 120);

    const baseDelay = Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;

    const hourOfDay = new Date().getHours();
    let multiplier = 1;

    if (hourOfDay >= 8 && hourOfDay <= 10) {
        multiplier = 0.7;
    } else if (hourOfDay >= 18 && hourOfDay <= 20) {
        multiplier = 1.3;
    } else if (hourOfDay < 6 || hourOfDay > 22) {
        multiplier = 2;
    }

    return Math.floor(baseDelay * multiplier);
}

function calculateEngagementScore(lead) {
    let score = 0.5;

    if (lead.first_name) score += 0.1;
    if (lead.last_name) score += 0.05;
    if (lead.company) score += 0.1;
    if (lead.website) score += 0.1;
    if (lead.status === 'replied') score += 0.15;
    else if (lead.status === 'opened') score += 0.1;
    else if (lead.status === 'clicked') score += 0.15;

    const daysSinceCreated = Math.floor((Date.now() - new Date(lead.createdAt).getTime()) / (1000 * 60 * 60 * 24));
    if (daysSinceCreated < 7) score += 0.05;
    else if (daysSinceCreated > 30) score -= 0.1;

    return Math.max(0, Math.min(1, score));
}

async function updateDomainStats(domainId, event) {
    const domain = await prisma.domain.findUnique({ where: { id: domainId } });
    if (!domain) return;

    const updates = {};

    if (event === 'bounce_hard') {
        const denom = Math.max(20, domain.emails_today || 20);
        updates.bounce_rate = Math.min(1, (domain.bounce_rate || 0) + (1 / denom));
    } else if (event === 'bounce_soft') {
        const denom = Math.max(20, domain.emails_today || 20);
        updates.bounce_rate = Math.min(1, (domain.bounce_rate || 0) + (0.5 / denom));
    } else if (event === 'spam_complaint') {
        const denom = Math.max(50, domain.emails_today || 50);
        updates.spam_rate = Math.min(1, (domain.spam_rate || 0) + (1 / denom));
    } else if (event === 'delivered') {
        updates.emails_today = domain.emails_today + 1;
    } else if (event === 'open') {
        updates.reputation_score = Math.min(1, (domain.reputation_score || 0) + 0.001);
    }

    if (Object.keys(updates).length > 0) {
        await prisma.domain.update({
            where: { id: domainId },
            data: updates
        });
    }
}

async function updateInboxStats(inboxId, event) {
    const inbox = await prisma.inbox.findUnique({ where: { id: inboxId } });
    if (!inbox) return;

    const updates = {};

    if (event === 'sent') {
        updates.sent_today = inbox.sent_today + 1;
    } else if (event === 'reply') {
        updates.replied = (inbox.replied || 0) + 1;
        updates.reputation_score = Math.min(1, (inbox.reputation_score || 0.5) + 0.02);
    } else if (event === 'open') {
        updates.opens_count = (inbox.opens_count || 0) + 1;
        updates.reputation_score = Math.min(1, (inbox.reputation_score || 0.5) + 0.005);
    } else if (event === 'click') {
        updates.clicks_count = (inbox.clicks_count || 0) + 1;
        updates.reputation_score = Math.min(1, (inbox.reputation_score || 0.5) + 0.01);
    } else if (event === 'spam_complaint') {
        updates.spam_complaints = (inbox.spam_complaints || 0) + 1;
        updates.reputation_score = Math.max(0, (inbox.reputation_score || 0.5) - 0.1);
    }

    if (Object.keys(updates).length > 0) {
        await prisma.inbox.update({
            where: { id: inboxId },
            data: updates
        });
    }
}

async function resetDailyCounters() {
    await prisma.domain.updateMany({
        data: { emails_today: 0 }
    });

    await prisma.inbox.updateMany({
        data: { sent_today: 0 }
    });

    await prisma.campaign.updateMany({
        data: { sent_today: 0 }
    });
}

cron.schedule('0 0 * * *', async () => {
    console.log('[Deliverability] Resetting daily counters at midnight');
    await resetDailyCounters();
});

module.exports = {
    calculateInboxScore,
    shouldPauseDomain,
    selectBestInboxes,
    getEligibleInboxes,
    getDomainPool,
    calculateHumanDelay,
    calculateEngagementScore,
    updateDomainStats,
    updateInboxStats,
    resetDailyCounters,
    DELIVERABILITY_WEIGHTS,
    BOUNCE_THRESHOLDS,
    SPAM_THRESHOLD
};
