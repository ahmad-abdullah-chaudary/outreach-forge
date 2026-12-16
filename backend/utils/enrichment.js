const { callAI } = require('./aiClient');

function normalizeWebsiteUrl(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
        const u = new URL(withProto);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        const host = u.hostname.toLowerCase();
        if (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '0.0.0.0' ||
            host.startsWith('10.') ||
            host.startsWith('192.168.') ||
            host.startsWith('169.254.') ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(host)
        ) {
            return null;
        }
        return u.toString();
    } catch {
        return null;
    }
}

async function scrapeWebsiteSummary(website) {
    const url = normalizeWebsiteUrl(website);
    if (!url) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'OutReachForge-Enrichment/1.0' }
        });
        if (!res.ok) return null;
        const html = await res.text();
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        const metaMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
        const stripped = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 2200);

        return {
            url,
            title: titleMatch ? titleMatch[1].trim() : '',
            description: metaMatch ? metaMatch[1].trim() : '',
            excerpt: stripped
        };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function enrichLeadWithAI(lead) {
    const summary = lead.website ? await scrapeWebsiteSummary(lead.website) : null;
    const contextParts = [
        `Prospect: ${lead.first_name || ''} ${lead.last_name || ''}`.trim(),
        lead.company ? `Company: ${lead.company}` : '',
        lead.industry ? `Industry: ${lead.industry}` : '',
        summary?.title ? `Website Title: ${summary.title}` : '',
        summary?.description ? `Meta Description: ${summary.description}` : '',
        summary?.excerpt ? `Homepage Excerpt: ${summary.excerpt.slice(0, 1400)}` : ''
    ].filter(Boolean).join('\n');

    const prompt = `Analyze this prospect and company info, then return ONLY valid JSON with two keys:
{
  "ai_icebreaker": "1 concise, natural, personalized opening sentence referencing something specific from their website or company (max 25 words, no fluff)",
  "pain_point": "1 short phrase describing a likely operational or growth bottleneck they face (max 12 words)"
}

${contextParts}`;

    const raw = await callAI(
        'You are a B2B sales researcher. Return ONLY valid JSON with keys ai_icebreaker and pain_point.',
        prompt,
        { temperature: 0.5, maxTokens: 250 }
    );

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    return {
        ai_icebreaker: String(parsed.ai_icebreaker || '').trim(),
        pain_point: String(parsed.pain_point || '').trim(),
        scraped_url: summary?.url || null
    };
}

module.exports = { normalizeWebsiteUrl, scrapeWebsiteSummary, enrichLeadWithAI };
