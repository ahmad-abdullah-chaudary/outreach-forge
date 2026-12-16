/**
 * OutReachForge Spintax Engine
 * Purpose: Generates polymorphic content to evade ESP fingerprinting filters.
 * Support: Nested Spintax {Hello|{Hi|Hey}}
 */

/**
 * @param {string} text
 * @returns {string}
 */
function processSpintax(text) {
    if (!text) return "";

    let spintaxPattern = /\{([^{}]+)\}/;
    let match;

    while ((match = spintaxPattern.exec(text))) {
        let options = match[1].split('|');
        let chosen = options[Math.floor(Math.random() * options.length)];
        text = text.replace(match[0], chosen);
    }

    return text;
}

/**
 * Human-Mimicry Delay Generator
 * Returns a randomized delay in milliseconds using Gaussian dist principle
 */
function getHumanDelay(minSeconds = 30, maxSeconds = 120) {
    const range = maxSeconds - minSeconds;
    const random = Math.random();
    // Weighted towards the middle of the range to look "natural"
    const jitter = (random * random * range);
    return Math.floor((minSeconds + jitter) * 1000);
}

/**
 * Neural-Heuristic Sentiment Engine
 * Purpose: Categorizes lead replies into actionable buckets.
 * Protects reputation by auto-identifying opt-outs.
 */
/**
 * @param {string} text
 * @returns {"opt_out" | "interested" | "ooo" | "neutral"}
 */
function analyzeSentiment(text) {
    if (!text) return 'neutral';
    const lowText = text.toLowerCase();

    // 1. Opt-out Signatures (HIGH WEIGHT)
    const killPatterns = ['stop', 'unsubscribe', 'remove me', 'wrong person', 'don\'t contact', 'cease', 'not interested'];
    if (killPatterns.some(p => lowText.includes(p))) {
        return 'opt_out';
    }

    // 2. Interest Analysis (Weighted Score)
    let interestScore = 0;
    const weights = {
        'interested': 5,
        'demo': 4,
        'meeting': 4,
        'call': 3,
        'zoom': 3,
        'talk': 2,
        'available': 3,
        'send': 1,
        'tell me': 1,
        'price': 2,
        'cost': 2,
        'calendar': 4
    };

    for (const [key, val] of Object.entries(weights)) {
        if (lowText.includes(key)) interestScore += val;
    }

    if (interestScore >= 5) return 'interested';

    // 3. OOO / Auto-Reply Patterns
    const autoReplyPatterns = ['out of office', 'automatic reply', 'will be back on', 'vacation', 'sick leave'];
    if (autoReplyPatterns.some(p => lowText.includes(p))) {
        return 'ooo';
    }

    return 'neutral';
}

async function analyzeSentimentSmart(text) {
    const heuristic = analyzeSentiment(text);
    if (heuristic === 'opt_out') return 'opt_out'; // Always trust explicit opt-out keywords immediately
    try {
        const { callAI } = require('./aiClient');
        const res = await callAI({
            system: 'Classify the email reply into exactly one word: interested, opt_out, ooo, or neutral.',
            prompt: String(text || '').slice(0, 800),
            temperature: 0,
            maxTokens: 10
        });
        const label = res.text.trim().toLowerCase();
        if (['interested', 'opt_out', 'ooo', 'neutral'].includes(label)) return label;
    } catch {
        // AI not configured or unreachable — silently use fast heuristic
    }
    return heuristic;
}

module.exports = { processSpintax, getHumanDelay, analyzeSentiment, analyzeSentimentSmart };
