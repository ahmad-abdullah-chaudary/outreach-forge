import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const ApiKeys = ({ state, setState, showToast, apiCall, confirm }) => {
    const { apiKeys } = state;
    const [modal, setModal] = useState(false);
    const [name, setName] = useState('');
    const [newKey, setNewKey] = useState(null);
    const [copied, setCopied] = useState(false);

    const create = async () => {
        if (!name.trim()) { showToast('Key name required', 'error'); return; }
        const key = 'of_live_sk_' + Math.random().toString(36).substr(2, 24);
        try {
            await apiCall('/apikeys', 'POST', { name, key, active: true });
            setNewKey(key);
            setName('');
            showToast('API key generated');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const revoke = async (id) => {
        try {
            await apiCall(`/apikeys/${id}`, 'PATCH', { active: false });
            showToast('API key revoked');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const del = async (id) => {
        const ok = await confirm({ title: 'Delete API Key', message: 'Delete this API key forever? Any integration currently using it will be broken immediately.', confirmLabel: 'Delete Key' });
        if (!ok) return;
        try {
            await apiCall(`/apikeys/${id}`, 'DELETE');
            showToast('API key deleted');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const copyKey = (key) => { navigator.clipboard?.writeText(key).catch(() => { }); setCopied(true); setTimeout(() => setCopied(false), 2000); showToast('Key copied to clipboard'); };

    const ENDPOINTS = [
        { method: 'POST', path: '/api/auth/login', desc: 'Authenticate, return JWT' },
        { method: 'POST', path: '/api/campaigns', desc: 'Create campaign' },
        { method: 'GET', path: '/api/campaigns/:id/stats', desc: 'Campaign analytics' },
        { method: 'POST', path: '/api/campaigns/:id/start', desc: 'Start campaign' },
        { method: 'POST', path: '/api/campaigns/:id/pause', desc: 'Pause campaign' },
        { method: 'POST', path: '/api/leads/import', desc: 'Bulk CSV import with dedup' },
        { method: 'DELETE', path: '/api/leads/:id', desc: 'GDPR delete + suppress' },
        { method: 'GET', path: '/api/domains', desc: 'List domains + health' },
        { method: 'POST', path: '/api/domains/:id/verify', desc: 'Trigger DNS verification' },
        { method: 'GET', path: '/api/inboxes', desc: 'List inboxes + warmup status' },
        { method: 'GET', path: '/api/analytics/overview', desc: 'Global dashboard metrics' },
        { method: 'POST', path: '/api/webhooks', desc: 'Register outbound webhook' },
        { method: 'GET', path: '/api/queue/status', desc: 'Queue depth + worker health' },
    ];

    const methodColor = m => m === 'GET' ? 'var(--green)' : m === 'POST' ? 'var(--accent2)' : m === 'DELETE' ? 'var(--red)' : 'var(--yellow)';

    return (
        <Section title="API Keys" sub="Programmatic access. Rate limited: 100 req/min authenticated. JWT-authenticated sessions separate.">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
                <Card>
                    <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14, display: 'flex', justifyContent: 'space-between' }}>
                        API Keys
                        <Btn size="sm" onClick={() => setModal(true)}>+ Create Key</Btn>
                    </div>
                    {apiKeys.map(k => (
                        <div key={k.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                                <div>
                                    <div style={{ color: 'var(--text0)', fontWeight: 600, fontSize: 13 }}>{k.name}</div>
                                    <div style={{ color: 'var(--text2)', fontSize: 11, fontFamily: "var(--font-mono)", marginTop: 2 }}>
                                        {k.active ? k.key.substring(0, 20) + '...' : <span style={{ color: 'var(--red)' }}>REVOKED</span>}
                                    </div>
                                </div>
                                <Badge status={k.active ? 'active' : 'retired'} label={k.active ? 'Active' : 'Revoked'} />
                            </div>
                            <div style={{ display: 'flex', gap: 12, marginBottom: 8 }}>
                                <span style={{ color: 'var(--text2)', fontSize: 11 }}>Created: {new Date(k.createdAt || Date.now()).toLocaleDateString()}</span>
                                <span style={{ color: 'var(--text2)', fontSize: 11 }}>Last used: {k.last_used ? new Date(k.last_used).toLocaleDateString() : 'Never'}</span>
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                                {k.active && <Btn size="sm" variant="ghost" onClick={() => copyKey(k.key)}>Copy</Btn>}
                                {k.active && <Btn size="sm" variant="warning" onClick={() => revoke(k.id)}>Revoke</Btn>}
                                <Btn size="sm" variant="danger" onClick={() => del(k.id)}>Delete</Btn>
                            </div>
                        </div>
                    ))}
                    {apiKeys.length === 0 && <div style={{ color: 'var(--text2)', textAlign: 'center', padding: 20 }}>No API keys</div>}
                </Card>

                <Card>
                    <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>Rate Limits</div>
                    {[['Authenticated requests', '100 req/min per user'], ['Unauthenticated', '10 req/min per IP'], ['Bulk lead import', '500 leads per request'], ['Campaign start', '10 per hour'], ['Webhook events', 'Unlimited (outbound)']].map(([k, v]) => (
                        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                            <span style={{ color: 'var(--text2)' }}>{k}</span>
                            <span style={{ color: 'var(--accent)', fontFamily: "var(--font-mono)", fontWeight: 600 }}>{v}</span>
                        </div>
                    ))}
                </Card>
            </div>

            <Card style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)" }}>API Endpoints Reference</div>
                <Table
                    cols={[
                        { key: 'method', label: 'Method', render: r => <code style={{ color: methodColor(r.method), fontWeight: 700, fontFamily: "var(--font-mono)", fontSize: 12 }}>{r.method}</code> },
                        { key: 'path', label: 'Path', render: r => <code style={{ color: 'var(--text1)', fontFamily: "var(--font-mono)", fontSize: 12 }}>{r.path}</code> },
                        { key: 'desc', label: 'Description', render: r => <span style={{ fontSize: 13 }}>{r.desc}</span> },
                    ]}
                    rows={ENDPOINTS.map((e, i) => ({ ...e, id: i }))}
                />
            </Card>

            {modal && (
                <Modal title="Create API Key" onClose={() => { setModal(false); setNewKey(null) }} width={440}>
                    {!newKey ? (
                        <>
                            <Input label="Key Name" placeholder="e.g. Production API, Zapier Integration" value={name} onChange={e => setName(e.target.value)} />
                            <InfoBox type="warn">API key will only be shown once. Store it securely — it cannot be retrieved after creation.</InfoBox>
                            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                                <Btn variant="ghost" onClick={() => setModal(false)}>Cancel</Btn>
                                <Btn onClick={create}>Generate Key</Btn>
                            </div>
                        </>
                    ) : (
                        <>
                            <InfoBox type="success">Key created successfully! Copy it now — it won't be shown again.</InfoBox>
                            <div style={{ background: 'var(--bg1)', border: '1px solid var(--green)33', borderRadius: 8, padding: 14, marginBottom: 16 }}>
                                <code style={{ color: 'var(--green)', fontSize: 13, fontFamily: "var(--font-mono)", wordBreak: 'break-all' }}>{newKey}</code>
                            </div>
                            <Btn onClick={() => copyKey(newKey)} style={{ width: '100%', marginBottom: 10 }}>{copied ? '✓ Copied!' : 'Copy to Clipboard'}</Btn>
                            <Btn variant="ghost" style={{ width: '100%' }} onClick={() => { setModal(false); setNewKey(null) }}>Done</Btn>
                        </>
                    )}
                </Modal>
            )}
        </Section>
    );
};
