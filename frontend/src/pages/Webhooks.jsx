import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Webhooks = ({ state, setState, showToast, apiCall, confirm }) => {
    const { webhooks } = state;
    const [modal, setModal] = useState(false);
    const [form, setForm] = useState({ url: '', events: [] });
    const [testModal, setTestModal] = useState(null);
    const [testPayload, setTestPayload] = useState('');

    const EVENTS = ['reply_received', 'bounce_detected', 'unsubscribe', 'campaign_completed', 'meeting_booked', 'spam_complaint', 'hard_bounce', 'campaign_started', 'campaign_paused'];

    const addWebhook = async () => {
        if (!form.url || form.events.length === 0) { showToast('URL and events required', 'error'); return; }
        if (!form.url.startsWith('https://')) { showToast('URL must use HTTPS', 'error'); return; }
        try {
            await apiCall('/webhooks', 'POST', {
                url: form.url,
                events: form.events,
                active: true,
                secret: 'whsec_' + Math.random().toString(36).substr(2, 16)
            });
            showToast('Webhook registered');
            setModal(false);
            setForm({ url: '', events: [] });
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const toggle = async (webhook) => {
        try {
            await apiCall(`/webhooks/${webhook.id}`, 'PATCH', { active: !webhook.active });
            showToast(`Webhook ${!webhook.active ? 'enabled' : 'disabled'}`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const del = async (id) => {
        const ok = await confirm({ title: 'Delete Webhook', message: 'Permanently delete this webhook configuration? External systems will stop receiving events.', confirmLabel: 'Delete Webhook' });
        if (!ok) return;
        try {
            await apiCall(`/webhooks/${id}`, 'DELETE');
            showToast('Webhook deleted');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const openTest = (w) => {
        const payload = { event: w.events[0] || 'reply_received', ts: new Date().toISOString(), data: { lead_email: 'test@example.com', campaign_id: 'c_test', inbox: 'alex@outreach-forge1.com' } };
        setTestPayload(JSON.stringify(payload, null, 2)); setTestModal(w);
    };

    const fireTest = async () => {
        try {
            await apiCall(`/webhooks/${testModal.id}/test`, 'POST');
            showToast(`Test event successfully fired to ${testModal?.url?.substring(0, 30)}...`);
            setTestModal(null);
        } catch (e) { }
    };

    const RECIPES = [
        { name: 'Slack Deal Alert', desc: 'Notify a Slack channel on interested replies & booked meetings', events: ['reply_received', 'meeting_booked'], placeholder: 'https://hooks.slack.com/services/...' },
        { name: 'Discord Reply Alert', desc: 'Post prospect replies & campaign milestones to Discord', events: ['reply_received', 'meeting_booked', 'campaign_completed'], placeholder: 'https://discord.com/api/webhooks/...' },
        { name: 'CRM Sync (HubSpot / Zapier / Make)', desc: 'Sync replies, opt-outs, and bounces to your CRM', events: ['reply_received', 'unsubscribe', 'bounce_detected', 'meeting_booked'], placeholder: 'https://hooks.zapier.com/hooks/catch/...' }
    ];

    const bookingWebhookUrl = `${BASE_URL}/api/public/booking-webhook`;

    return (
        <Section title="Webhooks" sub="Outbound event notifications & inbound Cal.com/Calendly booking sync."
            action={<Btn onClick={() => setModal(true)}>+ Register Webhook</Btn>}>
            <Card style={{ marginBottom: 20, padding: 18 }}>
                <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, marginBottom: 6 }}>Automation Recipes & Booking Sync</div>
                <div style={{ fontSize: 12.5, color: 'var(--text2)', marginBottom: 12 }}>
                    Point <strong>Cal.com</strong> or <strong>Calendly</strong> webhooks to this inbound endpoint to automatically mark leads as <code>meeting_booked</code> and stop follow-ups:
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
                    <code style={{ background: 'var(--bg0)', border: '1px solid var(--border)', padding: '6px 10px', borderRadius: 6, fontSize: 12, fontFamily: 'var(--font-mono)' }}>{bookingWebhookUrl}</code>
                    <Btn size="sm" variant="secondary" onClick={() => { navigator.clipboard?.writeText(bookingWebhookUrl); showToast('Booking webhook URL copied'); }}>Copy URL</Btn>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
                    {RECIPES.map(r => (
                        <div key={r.name} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg0)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
                            <div>
                                <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text0)' }}>{r.name}</div>
                                <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>{r.desc}</div>
                            </div>
                            <Btn size="sm" variant="secondary" onClick={() => { setForm({ url: r.placeholder, events: r.events }); setModal(true); }}>Use Recipe</Btn>
                        </div>
                    ))}
                </div>
            </Card>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20 }}>
                {(webhooks || []).map(w => (
                    <Card key={w.id}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                            <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: w.active ? 'var(--green)' : 'var(--text3)' }} />
                                    <span style={{ color: 'var(--text0)', fontWeight: 700, fontSize: 13, fontFamily: "var(--font-mono)" }}>{w.url}</span>
                                    <Badge status={w.active ? 'active' : 'paused'} />
                                </div>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                                    {w.events.map(e => <Chip key={e} label={e} color="var(--accent2)" />)}
                                </div>
                                <div style={{ display: 'flex', gap: 16 }}>
                                    <span style={{ color: 'var(--text2)', fontSize: 12 }}>Created: {new Date(w.createdAt).toLocaleDateString()}</span>
                                    <span style={{ color: 'var(--text2)', fontSize: 12 }}>Secret: <code style={{ background: 'var(--bg3)', padding: '1px 6px', borderRadius: 3, fontSize: 11, fontFamily: "var(--font-mono)" }}>{w.secret?.substring(0, 15)}...</code></span>
                                </div>
                            </div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                <Btn size="sm" variant="ghost" onClick={() => openTest(w)}>Test</Btn>
                                <Btn size="sm" variant="secondary" onClick={() => toggle(w)}>{w.active ? 'Disable' : 'Enable'}</Btn>
                                <Btn size="sm" variant="danger" onClick={() => del(w.id)}>Delete</Btn>
                            </div>
                        </div>
                    </Card>
                ))}
                {webhooks.length === 0 && <div style={{ textAlign: 'center', padding: 60, color: 'var(--text2)' }}>No webhooks registered</div>}
            </div>

            <Card>
                <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 13, fontFamily: "var(--font-mono)", marginBottom: 12 }}>Security & Signature Verification</div>
                <InfoBox type="info">All outbound events are signed with HMAC-SHA256. Verify the <code style={{ background: 'var(--bg3)', padding: '1px 5px', borderRadius: 3, fontSize: 11 }}>X-OutReachForge-Signature</code> header using your webhook secret to ensure authenticity.</InfoBox>
                <div style={{ background: 'var(--bg1)', borderRadius: 8, padding: 14 }}>
                    <div style={{ color: 'var(--text2)', fontSize: 11, marginBottom: 8 }}>Verification example (Node.js):</div>
                    <pre style={{ color: 'var(--accent2)', fontSize: 11, fontFamily: "var(--font-mono)", whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{`const crypto = require('crypto');
const sig = req.headers['x-outreachforge-signature'];
const expected = crypto.createHmac('sha256', WEBHOOK_SECRET)
  .update(JSON.stringify(req.body)).digest('hex');
if (sig !== expected) throw new Error('Invalid signature');`}</pre>
                </div>
            </Card>

            {
                modal && (
                    <Modal title="Register Webhook" subtitle="HTTPS required. Webhook secret will be generated automatically." onClose={() => setModal(false)} width={560}>
                        <Input label="Endpoint URL *" placeholder="https://hooks.zapier.com/..." value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} helper="Must be HTTPS. HTTP endpoints are not supported." />
                        <div style={{ marginBottom: 16 }}>
                            <div style={{ color: 'var(--text1)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: .8, marginBottom: 10 }}>Subscribe to Events *</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                {EVENTS.map(e => (
                                    <button key={e} onClick={() => setForm(f => ({ ...f, events: f.events.includes(e) ? f.events.filter(x => x !== e) : [...f.events, e] }))}
                                        style={{ padding: '6px 12px', borderRadius: 7, border: `1px solid ${form.events.includes(e) ? 'var(--accent2)' : 'var(--border2)'}`, background: form.events.includes(e) ? '#0070ff0a' : 'transparent', color: form.events.includes(e) ? 'var(--accent2)' : 'var(--text2)', fontSize: 12, cursor: 'pointer', fontFamily: "var(--font-mono)" }}>
                                        {e}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                            <Btn variant="ghost" onClick={() => setModal(false)}>Cancel</Btn>
                            <Btn onClick={addWebhook}>Register Webhook</Btn>
                        </div>
                    </Modal>
                )
            }

            {
                testModal && (
                    <Modal title="Test Webhook" subtitle={`Sending test event to ${testModal.url}`} onClose={() => setTestModal(null)} width={520}>
                        <div style={{ marginBottom: 16 }}>
                            <div style={{ color: 'var(--text1)', fontSize: 11, fontWeight: 600, marginBottom: 8 }}>Test Payload:</div>
                            <pre style={{ background: 'var(--bg1)', borderRadius: 8, padding: 14, color: 'var(--accent2)', fontSize: 12, fontFamily: "var(--font-mono)", overflow: 'auto', maxHeight: 200 }}>{testPayload}</pre>
                        </div>
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                            <Btn variant="ghost" onClick={() => setTestModal(null)}>Cancel</Btn>
                            <Btn onClick={fireTest}>Fire Test Event</Btn>
                        </div>
                    </Modal>
                )
            }
        </Section >
    );
};
