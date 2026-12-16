const { getPrisma } = require('./db');

const prisma = getPrisma();

const DEFAULT_BASES = {
    openai: 'https://api.openai.com/v1',
    openrouter: 'https://openrouter.ai/api/v1',
    deepseek: 'https://api.deepseek.com/v1',
    claude: 'https://api.anthropic.com/v1',
    gemini: 'https://generativelanguage.googleapis.com/v1beta',
    openai_compatible: 'http://localhost:11434/v1',
};

const DEFAULT_MODELS = {
    openai: 'gpt-4o-mini',
    openrouter: 'anthropic/claude-3.5-sonnet',
    deepseek: 'deepseek-chat',
    claude: 'claude-3-5-sonnet-latest',
    gemini: 'gemini-2.0-flash',
    openai_compatible: 'llama3.2',
};

async function getAIConfig(override = null) {
    if (override && override.ai_provider) {
        return override;
    }
    const row = await prisma.setting.findUnique({ where: { key: 'global_settings' } });
    if (!row?.value) return null;
    try {
        return JSON.parse(row.value);
    } catch {
        return null;
    }
}

async function callAI({ system = 'You are a helpful cold email copywriting assistant.', prompt, temperature = 0.7, maxTokens = 900, overrideConfig = null }) {
    const cfg = await getAIConfig(overrideConfig);
    if (!cfg || !cfg.ai_provider) {
        throw new Error('AI Copilot is not configured. Go to Settings → AI Copilot (BYOK) to set your provider and API key.');
    }

    const provider = cfg.ai_provider;
    const apiKey = (cfg.ai_api_key || '').trim();
    const model = (cfg.ai_model || DEFAULT_MODELS[provider] || 'gpt-4o-mini').trim();
    const baseUrl = (cfg.ai_base_url || DEFAULT_BASES[provider] || '').replace(/\/+$/, '');

    if (provider !== 'openai_compatible' && !apiKey) {
        throw new Error(`API key is required for ${provider}. Configure it in Settings → AI Copilot (BYOK).`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);

    try {
        if (provider === 'claude') {
            const res = await fetch(`${baseUrl}/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                },
                body: JSON.stringify({
                    model,
                    max_tokens: maxTokens,
                    temperature,
                    system,
                    messages: [{ role: 'user', content: prompt }],
                }),
                signal: controller.signal,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error?.message || `Claude API error (${res.status})`);
            const text = data.content?.map(c => c.text).join('') || '';
            return { text, provider, model };
        }

        if (provider === 'gemini') {
            const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: system }] },
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { temperature, maxOutputTokens: maxTokens },
                }),
                signal: controller.signal,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error?.message || `Gemini API error (${res.status})`);
            const text = data.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
            return { text, provider, model };
        }

        // OpenAI, OpenRouter, DeepSeek, and OpenAI-Compatible
        const headers = {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            ...(provider === 'openrouter' ? { 'HTTP-Referer': cfg.app_url || 'http://localhost:5173', 'X-Title': 'OutReachForge' } : {}),
        };

        const res = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model,
                temperature,
                max_tokens: maxTokens,
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: prompt },
                ],
            }),
            signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || `${provider} API error (${res.status})`);
        const text = data.choices?.[0]?.message?.content || '';
        return { text, provider, model };
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { callAI, getAIConfig };
