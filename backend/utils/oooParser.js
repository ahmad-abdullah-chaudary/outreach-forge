const { callAI } = require('./aiClient');

const OOO_RE = /\b(out of (the )?office|away from (my )?desk|on (vacation|leave|pto|holiday)|annual leave|auto[- ]?reply|automatic reply|limited access to email|currently unavailable)\b/i;

function isOutOfOffice(text) {
    return OOO_RE.test(text || '');
}

function parseDateCandidate(raw) {
    if (!raw) return null;
    const now = new Date();
    let candidate = new Date(raw);
    if (isNaN(candidate.getTime())) {
        // Try appending current year if missing (e.g. "March 18" or "18 March")
        candidate = new Date(`${raw} ${now.getFullYear()}`);
    }
    if (isNaN(candidate.getTime())) return null;
    // If parsed date is in the past by > 7 days, roll forward 1 year
    if (candidate.getTime() < now.getTime() - 7 * 86400000) {
        candidate.setFullYear(candidate.getFullYear() + 1);
    }
    return candidate;
}

async function extractOooReturnDate(text) {
    if (!text) return null;
    const patterns = [
        /(?:return(?:ing)?|back(?:\s+in(?:\s+the)?\s+office)?|until|through|till)\s+(?:on\s+)?([A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)/i,
        /(?:return(?:ing)?|back|until|through|till)\s+(?:on\s+)?(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i,
        /(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+\d{4})?)/i
    ];

    for (const re of patterns) {
        const m = text.match(re);
        if (m && m[1]) {
            const parsed = parseDateCandidate(m[1].replace(/(\d+)(st|nd|rd|th)/i, '$1'));
            if (parsed) {
                const resume = new Date(parsed.getTime() + 86400000);
                resume.setHours(9, 0, 0, 0);
                return resume;
            }
        }
    }

    // AI fallback if BYOK AI is configured
    try {
        const aiResp = await callAI(
            'Extract the return date from this Out-of-Office email. Reply with ONLY YYYY-MM-DD, or NONE if no date is mentioned.',
            text.slice(0, 1000),
            { temperature: 0, maxTokens: 20 }
        );
        const isoMatch = aiResp.match(/\d{4}-\d{2}-\d{2}/);
        if (isoMatch) {
            const parsed = parseDateCandidate(isoMatch[0]);
            if (parsed) {
                const resume = new Date(parsed.getTime() + 86400000);
                resume.setHours(9, 0, 0, 0);
                return resume;
            }
        }
    } catch { /* AI optional */ }

    // Default: +3 days if OOO detected without an explicit date
    const fallback = new Date(Date.now() + 3 * 86400000);
    fallback.setHours(9, 0, 0, 0);
    return fallback;
}

module.exports = { isOutOfOffice, extractOooReturnDate };
