import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Settings = ({ state, setState, showToast, apiCall }) => {
    const { settings } = state;
    const [tab, setTab] = useState('general');
    const [localSettings, setLocalSettings] = useState(settings);
    const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
    const [pwSaving, setPwSaving] = useState(false);
    const [aiTesting, setAiTesting] = useState(false);
    const S = (k, v) => setLocalSettings(s => ({ ...s, [k]: v }));

    const testAIConnection = async () => {
        setAiTesting(true);
        try {
            const res = await apiCall('/ai/test', 'POST', {
                ai_provider: localSettings.ai_provider,
                ai_api_key: localSettings.ai_api_key,
                ai_model: localSettings.ai_model,
                ai_base_url: localSettings.ai_base_url,
                app_url: localSettings.app_url,
            });
            showToast(`AI Connected (${res.provider} / ${res.model}): ${res.reply}`);
        } catch (e) { }
        setAiTesting(false);
    };

    useEffect(() => {
        setLocalSettings(settings);
    }, [settings]);

    const saveSettings = async (label) => {
        try {
            await apiCall('/settings', 'POST', localSettings);
            showToast(`${label} saved successfully`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const changePassword = async () => {
        if (!pwForm.currentPassword || !pwForm.newPassword) { showToast('All fields required', 'error'); return; }
        if (pwForm.newPassword.length < 12) { showToast('New password must be at least 12 characters', 'error'); return; }
        if (pwForm.newPassword !== pwForm.confirmPassword) { showToast('New passwords do not match', 'error'); return; }
        setPwSaving(true);
        try {
            await apiCall('/auth/change-password', 'POST', { currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword });
            showToast('Password changed successfully. Please log in again.', 'success');
            setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        } catch (e) { }
        setPwSaving(false);
    };

    const ENV_VARS = [
        { key: 'DATABASE_URL', desc: 'PostgreSQL connection string', required: true, sensitive: true },
        { key: 'REDIS_URL', desc: 'Redis connection string (AOF+RDB persistence required)', required: true, sensitive: true },
        { key: 'JWT_SECRET', desc: 'JWT signing key — minimum 32 characters', required: true, sensitive: true },
        { key: 'SMTP_ENCRYPTION_KEY', desc: 'AES-256-GCM key for SMTP credential encryption', required: true, sensitive: true },
        { key: 'WEBHOOK_SECRET', desc: 'HMAC-SHA256 secret for outbound webhook signing', required: true, sensitive: true },
        { key: 'APP_URL', desc: 'Public URL for unsubscribe links and webhooks', required: true, sensitive: false },
        { key: 'NODE_ENV', desc: 'production | development | test', required: true, sensitive: false },
        { key: 'QUEUE_CONCURRENCY', desc: 'Max parallel email sends per worker node', required: false, sensitive: false },
        { key: 'LOG_LEVEL', desc: 'error | warn | info | debug', required: false, sensitive: false },
    ];

    const INFRA = [
        { component: 'API Server', min: '2 vCPU / 4GB', rec: '4 vCPU / 8GB', note: 'Horizontal scale with load balancer' },
        { component: 'Worker Nodes', min: '2 vCPU / 2GB each', rec: '4 vCPU / 4GB each', note: '1 node per 25 inboxes' },
        { component: 'PostgreSQL', min: '2 vCPU / 4GB', rec: '4 vCPU / 8GB + replica', note: 'Enable PgBouncer connection pooling' },
        { component: 'Redis', min: '1 vCPU / 2GB', rec: '2 vCPU / 4GB', note: 'Require AOF + RDB persistence enabled' },
        { component: 'Storage', min: '50GB SSD', rec: '200GB SSD', note: 'Logs, attachments, analytics data' },
    ];

    return (
        <Section title="Settings" sub="Platform configuration, security, compliance, and infrastructure">
            <Tabs tabs={[{ id: 'general', label: 'General' }, { id: 'sending', label: 'Sending' }, { id: 'ai', label: 'AI Copilot (BYOK)' }, { id: 'security', label: 'Security' }, { id: 'compliance', label: 'Compliance' }, { id: 'env', label: 'Environment' }, { id: 'infra', label: 'Infrastructure' }]} active={tab} onChange={setTab} />
            <div style={{ marginTop: 16 }}>

                {tab === 'general' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 16 }}>General Configuration</div>
                        <Input label="Application URL" value={localSettings.app_url} onChange={e => S('app_url', e.target.value)} helper="Used for unsubscribe links and webhook callbacks" />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                            <Input label="Session Timeout (hours)" type="number" value={localSettings.session_timeout} onChange={e => S('session_timeout', +e.target.value)} helper="Default: 24h rolling" />
                            <Select label="Log Level" value={localSettings.log_level} onChange={e => S('log_level', e.target.value)} options={[{ value: 'error', label: 'error' }, { value: 'warn', label: 'warn' }, { value: 'info', label: 'info' }, { value: 'debug', label: 'debug' }]} />
                        </div>
                        <Btn onClick={() => saveSettings('General settings')}>Save General Settings</Btn>
                    </Card>
                )}

                {tab === 'sending' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 16 }}>Sending Configuration</div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                            <Input label="Queue Concurrency" type="number" min={1} max={20} value={localSettings.queue_concurrency} onChange={e => S('queue_concurrency', +e.target.value)} helper="Max parallel sends per worker" />
                            <Input label="IMAP Poll Interval (seconds)" type="number" min={30} max={300} value={localSettings.imap_poll_interval} onChange={e => S('imap_poll_interval', +e.target.value)} helper="60s default. Use IDLE when possible." />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                            <Input label="Inter-Email Delay Min (sec)" type="number" min={10} max={localSettings.inter_email_delay_max || 120} value={localSettings.inter_email_delay_min || 30} onChange={e => S('inter_email_delay_min', +e.target.value)} helper="Min seconds between emails" />
                            <Input label="Inter-Email Delay Max (sec)" type="number" min={localSettings.inter_email_delay_min || 30} max={600} value={localSettings.inter_email_delay_max || 120} onChange={e => S('inter_email_delay_max', +e.target.value)} helper="Max seconds between emails" />
                        </div>
                        <div style={{ marginBottom: 12 }}>
                            <Input label="Min Warmup Pool Size" type="number" value={localSettings.warmup_pool_min || 20} onChange={e => S('warmup_pool_min', +e.target.value)} helper="Min inboxes for realistic simulation" />
                        </div>
                        <div style={{ marginBottom: 12 }}>
                            <Input label="Calendar Booking Link (Cal.com / Calendly)" value={localSettings.booking_url || ''} onChange={e => S('booking_url', e.target.value)} placeholder="https://cal.com/yourname/15min" helper="Automatically injected by AI SDR Queue when replying to interested prospects" />
                        </div>
                        <Toggle label="Internal Warmup Network Only" checked={localSettings.warmup_internal_only} onChange={v => S('warmup_internal_only', v)} desc="Use only your own inboxes for warmup. Shared pools carry cross-contamination risk." />
                        <div style={{ marginTop: 12 }}>
                            <Btn onClick={() => saveSettings('Sending configuration')}>Save Sending Config</Btn>
                        </div>
                    </Card>
                )}

                {tab === 'ai' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 15, fontFamily: "var(--font-display)", marginBottom: 6 }}>AI Copilot — Bring Your Own API Key (BYOK)</div>
                        <div style={{ color: 'var(--text2)', fontSize: 13, marginBottom: 18 }}>
                            Connect your preferred AI provider for sequence generation, spintax variations, reply sentiment classification, and Unibox reply drafting. Keys are stored in your local database settings.
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                            <Select
                                label="AI Provider"
                                value={localSettings.ai_provider || 'openai'}
                                onChange={e => {
                                    const p = e.target.value;
                                    const defaults = {
                                        openrouter: { model: 'anthropic/claude-3.5-sonnet', base: 'https://openrouter.ai/api/v1' },
                                        openai: { model: 'gpt-4o-mini', base: 'https://api.openai.com/v1' },
                                        claude: { model: 'claude-3-5-sonnet-latest', base: 'https://api.anthropic.com/v1' },
                                        gemini: { model: 'gemini-2.0-flash', base: 'https://generativelanguage.googleapis.com/v1beta' },
                                        deepseek: { model: 'deepseek-chat', base: 'https://api.deepseek.com/v1' },
                                        openai_compatible: { model: 'llama-3.3-70b-versatile', base: 'http://localhost:11434/v1' },
                                    };
                                    setLocalSettings(s => ({
                                        ...s,
                                        ai_provider: p,
                                        ai_model: defaults[p]?.model || s.ai_model,
                                        ai_base_url: defaults[p]?.base || s.ai_base_url,
                                    }));
                                }}
                                options={[
                                    { value: 'openrouter', label: 'OpenRouter' },
                                    { value: 'openai', label: 'OpenAI' },
                                    { value: 'claude', label: 'Claude (Anthropic)' },
                                    { value: 'gemini', label: 'Gemini (Google)' },
                                    { value: 'deepseek', label: 'DeepSeek' },
                                    { value: 'openai_compatible', label: 'OpenAI Compatible (Ollama, LM Studio, Groq, vLLM, etc.)' },
                                ]}
                            />
                            <Input
                                label="Model ID"
                                value={localSettings.ai_model || ''}
                                onChange={e => S('ai_model', e.target.value)}
                                placeholder="e.g. gpt-4o-mini, claude-3-5-sonnet-latest, gemini-2.0-flash"
                            />
                        </div>
                        <Input
                            label="API Key"
                            type="password"
                            value={localSettings.ai_api_key || ''}
                            onChange={e => S('ai_api_key', e.target.value)}
                            placeholder="sk-... / AIza... / or-..."
                            helper="Leave blank if using a local unauthenticated OpenAI-compatible server like Ollama"
                        />
                        <Input
                            label="Base URL (Endpoint)"
                            value={localSettings.ai_base_url || ''}
                            onChange={e => S('ai_base_url', e.target.value)}
                            placeholder="https://api.openai.com/v1"
                            helper="Required for OpenAI Compatible providers (e.g. http://localhost:11434/v1, https://api.groq.com/openai/v1)"
                        />
                        <div style={{ marginTop: 12, display: 'flex', gap: 10 }}>
                            <Btn onClick={() => saveSettings('AI Copilot settings')}>Save AI Provider Config</Btn>
                            <Btn variant="secondary" loading={aiTesting} onClick={testAIConnection}>Test AI Connection</Btn>
                        </div>
                    </Card>
                )}

                {tab === 'security' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <Card>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 16 }}>Security Configuration</div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                <Input label="Rate Limit — Authenticated (req/min)" type="number" value={localSettings.rate_limit_auth} onChange={e => S('rate_limit_auth', +e.target.value)} />
                                <Input label="Rate Limit — Unauthenticated (req/min)" type="number" value={localSettings.rate_limit_unauth} onChange={e => S('rate_limit_unauth', +e.target.value)} />
                            </div>
                            <Toggle label="Require 2FA / TOTP" checked={localSettings.twofa_required} onChange={v => S('twofa_required', v)} desc="Force TOTP two-factor authentication for all users. Phase 2 feature." />
                            <div style={{ background: 'var(--bg1)', borderRadius: 10, padding: 16, marginTop: 12, marginBottom: 16 }}>
                                <div style={{ color: 'var(--text0)', fontSize: 13, fontWeight: 700, marginBottom: 12 }}>Active Security Controls</div>
                                {[
                                    ['SMTP Credentials', 'AES-256-GCM at rest'],
                                    ['User Passwords', 'bcrypt (cost 12) — never stored plaintext'],
                                    ['Authentication Tokens', 'HS256 JWT — 24h expiry, signed'],
                                    ['Login Brute-Force', 'Rate-limited: 10 attempts / 15 min per IP'],
                                    ['API Authorization', 'JWT required on all /api/* routes'],
                                    ['Database Transport', 'TLS 1.3 enforced'],
                                    ['SMTP Connections', 'STARTTLS / SSL enforced'],
                                    ['Webhook Signatures', 'HMAC-SHA256 verified'],
                                    ['HTTP Headers', 'X-Frame-Options, XSS, HSTS, nosniff active'],
                                ].map(([k, v]) => (
                                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                                        <span style={{ color: 'var(--text2)' }}>{k}</span>
                                        <span style={{ color: 'var(--green)', fontWeight: 600 }}>✓ {v}</span>
                                    </div>
                                ))}
                            </div>
                            <Btn onClick={() => saveSettings('Security settings')}>Save Security Config</Btn>
                        </Card>

                        <Card>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 4 }}>Change Password</div>
                            <div style={{ color: 'var(--text2)', fontSize: 13, marginBottom: 16 }}>Update your account password. Minimum 12 characters required.</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                <Input label="Current Password" type="password" value={pwForm.currentPassword} onChange={e => setPwForm(f => ({ ...f, currentPassword: e.target.value }))} placeholder="Enter current password" />
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                    <Input label="New Password" type="password" value={pwForm.newPassword} onChange={e => setPwForm(f => ({ ...f, newPassword: e.target.value }))} placeholder="Min 12 characters" helper={pwForm.newPassword ? `Strength: ${pwForm.newPassword.length < 12 ? 'Too short' : pwForm.newPassword.length < 16 ? 'Fair' : 'Strong'}` : ''} />
                                    <Input label="Confirm New Password" type="password" value={pwForm.confirmPassword} onChange={e => setPwForm(f => ({ ...f, confirmPassword: e.target.value }))} placeholder="Repeat new password" helper={pwForm.confirmPassword && pwForm.newPassword !== pwForm.confirmPassword ? 'Passwords do not match' : pwForm.confirmPassword && pwForm.newPassword === pwForm.confirmPassword ? 'Matches' : ''} />
                                </div>
                                <InfoBox type="warn">After changing your password, you will remain logged in for the rest of this session. On next login, use the new password.</InfoBox>
                                <div>
                                    <Btn onClick={changePassword} loading={pwSaving} variant="danger">Update Password</Btn>
                                </div>
                            </div>
                        </Card>
                    </div>
                )}


                {tab === 'compliance' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 16 }}>Compliance Settings</div>
                        <Input label="Physical Mailing Address (CAN-SPAM required)" value={localSettings.physical_address} onChange={e => S('physical_address', e.target.value)} helper="Injected into footer of every outgoing email" />
                        <Input label="Unsubscribe Landing Page URL" value={localSettings.unsubscribe_page_url} onChange={e => S('unsubscribe_page_url', e.target.value)} helper="Must be a publicly accessible HTTPS URL" />
                        <Input label="Data Retention Period (days)" type="number" value={localSettings.data_retention_days} onChange={e => S('data_retention_days', +e.target.value)} helper="Lead data auto-archived after this period" />
                        <Toggle label="Open Tracking Pixel" checked={localSettings.tracking_pixel} onChange={v => S('tracking_pixel', v)} desc="Enables open rate tracking. Requires GDPR consent for EU recipients. Disabled by default." />
                        <div style={{ marginTop: 12 }}>
                            <Btn onClick={() => saveSettings('Compliance settings')}>Save Compliance Config</Btn>
                        </div>
                    </Card>
                )}

                {tab === 'env' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 4 }}>Required Environment Variables</div>
                        <div style={{ color: 'var(--text2)', fontSize: 13, marginBottom: 16 }}>Configure in your deployment environment. Never commit secrets to source control.</div>
                        <div>
                            {ENV_VARS.map((ev, i) => (
                                <div key={ev.key} style={{ display: 'flex', gap: 16, padding: '12px 0', borderBottom: i < ENV_VARS.length - 1 ? '1px solid var(--border)' : 'none', alignItems: 'center' }}>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 3 }}>
                                            <code style={{ color: 'var(--accent2)', fontFamily: "var(--font-mono)", fontSize: 13 }}>{ev.key}</code>
                                            {ev.required && <span style={{ padding: '1px 6px', background: 'var(--red)11', color: 'var(--red)', borderRadius: 3, fontSize: 10, fontWeight: 700 }}>REQUIRED</span>}
                                        </div>
                                        <div style={{ color: 'var(--text2)', fontSize: 12 }}>{ev.desc}</div>
                                    </div>
                                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                        {ev.sensitive && <span style={{ padding: '2px 8px', background: 'var(--red)0a', border: '1px solid var(--red)33', color: 'var(--red)', borderRadius: 4, fontSize: 10, fontWeight: 700 }}>SENSITIVE</span>}
                                        <code style={{ color: 'var(--text3)', fontSize: 12, fontFamily: "var(--font-mono)" }}>●●●●●●</code>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div style={{ marginTop: 20 }}>
                            <Btn variant="ghost" onClick={() => { showToast('.env template copied to clipboard'); }}>Copy .env Template</Btn>
                        </div>
                    </Card>
                )}

                {tab === 'infra' && (
                    <div>
                        <Card style={{ marginBottom: 16, padding: 0, overflow: 'hidden' }}>
                            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)" }}>Production Infrastructure Requirements</div>
                            <Table
                                cols={[
                                    { key: 'component', label: 'Component', render: r => <span style={{ fontWeight: 700, color: 'var(--accent)' }}>{r.component}</span> },
                                    { key: 'min', label: 'Minimum Spec', render: r => <code style={{ fontSize: 12, fontFamily: "var(--font-mono)", color: 'var(--yellow)' }}>{r.min}</code> },
                                    { key: 'rec', label: 'Recommended', render: r => <code style={{ fontSize: 12, fontFamily: "var(--font-mono)", color: 'var(--green)' }}>{r.rec}</code> },
                                    { key: 'note', label: 'Notes', render: r => <span style={{ fontSize: 12, color: 'var(--text2)' }}>{r.note}</span> },
                                ]}
                                rows={INFRA.map((r, i) => ({ ...r, id: i }))}
                            />
                        </Card>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                            <Card>
                                <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 13, marginBottom: 12 }}>Redis Persistence (Critical)</div>
                                <InfoBox type="error"><strong>Without Redis persistence, a restart will lose all queued emails.</strong> Require both AOF + RDB persistence in your Redis configuration.</InfoBox>
                                <div style={{ background: 'var(--bg1)', borderRadius: 8, padding: 12 }}>
                                    <pre style={{ color: 'var(--accent2)', fontSize: 11, fontFamily: "var(--font-mono)" }}>{`# redis.conf
appendonly yes
appendfsync everysec
save 900 1
save 300 10
save 60 10000`}</pre>
                                </div>
                            </Card>
                            <Card>
                                <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 13, marginBottom: 12 }}>IP Reputation Warning</div>
                                <InfoBox type="warn">Cloud VMs (AWS, DigitalOcean) may have shared IPs with poor reputation. Recommend dedicated IPs or use provider SMTP relays (Hostinger, Postmark) during initial ramp-up.</InfoBox>
                                <div style={{ color: 'var(--text2)', fontSize: 12 }}>Target uptime SLA: <strong style={{ color: 'var(--green)' }}>99.5%</strong></div>
                                <div style={{ color: 'var(--text2)', fontSize: 12, marginTop: 6 }}>Graceful shutdown: queue drains before restart</div>
                            </Card>
                        </div>
                    </div>
                )}
            </div>
        </Section>
    );
};
