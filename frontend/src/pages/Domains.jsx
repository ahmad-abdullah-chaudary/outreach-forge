import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Domains = ({ state, setState, showToast, apiCall, searchTerm, confirm }) => {
    const { domains } = state;
    const [modal, setModal] = useState(null);
    const [form, setForm] = useState({ domain_name: '', tracking_domain: '', daily_limit: 1000 });
    const [verifying, setVerifying] = useState(null);
    const [verifyingTrk, setVerifyingTrk] = useState(null);
    const [checkingBl, setCheckingBl] = useState(null);
    const [blResult, setBlResult] = useState(null);

    const checkBlacklist = async (id) => {
        setCheckingBl(id);
        try {
            const res = await apiCall(`/domains/${id}/blacklist-check`, 'POST');
            setBlResult(res);
        } catch (e) { }
        setCheckingBl(null);
    };

    const addDomain = async () => {
        if (!form.domain_name.trim()) { showToast('Domain name required', 'error'); return; }
        try {
            await apiCall('/domains', 'POST', {
                ...form,
                spf_verified: false, dkim_verified: false, dmarc_verified: false,
                status: 'retired', reputation_score: 0.1
            });
            showToast('Domain onboarded');
            setModal(null);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const verifyDNS = async (id) => {
        setVerifying(id);
        try {
            const res = await apiCall(`/domains/${id}/verify-dns`, 'POST');
            if (res.results.spf && res.results.dkim && res.results.dmarc) {
                showToast('Infrastructure Verified: DNS Protocols Active ✓', 'success');
            } else {
                const missing = [];
                if (!res.results.spf) missing.push('SPF');
                if (!res.results.dkim) missing.push('DKIM');
                if (!res.results.dmarc) missing.push('DMARC');
                showToast(`Verification Incomplete. Missing: ${missing.join(', ')}`, 'warning');
            }
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            showToast('DNS Lookup Failed. Ensure records are propagated.', 'error');
        } finally {
            setVerifying(null);
        }
    };

    const verifyTracking = async (id) => {
        setVerifyingTrk(id);
        try {
            const res = await apiCall(`/domains/${id}/verify-tracking`, 'POST');
            if (res.success) {
                showToast('CNAME tracking domain verified', 'success');
            } else {
                showToast('CNAME record not found yet. Point it to your server host.', 'warning');
            }
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
        setVerifyingTrk(null);
    };

    const delDomain = async (id) => {
        const ok = await confirm({ title: 'Decommission Domain', message: 'Permanent deletion will also destroy all associated inboxes and their warmup progress. This action cannot be reversed.', confirmLabel: 'Decommission' });
        if (!ok) return;
        try {
            await apiCall(`/domains/${id}`, 'DELETE');
            showToast('Domain decommissioned');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const CAPACITY = [
        { tier: 'Starter', domains: 5, inboxes: 3, per_inbox: 25, daily: 375, monthly: '11,250' },
        { tier: 'Growth', domains: 10, inboxes: 4, per_inbox: 30, daily: 1200, monthly: '36,000' },
        { tier: 'Scale', domains: 20, inboxes: 5, per_inbox: 35, daily: 3500, monthly: '105,000' },
        { tier: 'Enterprise', domains: 50, inboxes: 5, per_inbox: 40, daily: 10000, monthly: '300,000' },
    ];

    return (
        <Section title="Sending Domains" sub="SPF, DKIM, DMARC verification and DNSBL blacklist checks" action={<Btn onClick={() => setModal('add')} icon="＋">Add Domain</Btn>}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {domains.map(d => {
                    const allVerified = d.spf_verified && d.dkim_verified && d.dmarc_verified;
                    const healthColor = d.health_score > 0.8 ? 'var(--green)' : d.health_score > 0.5 ? 'var(--yellow)' : 'var(--red)';

                    return (
                        <Card key={d.id} style={{ border: !allVerified && d.status !== 'retired' ? '1px solid var(--red)44' : '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 24, padding: 4 }}>
                                <div style={{ flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                                        <div style={{ width: 40, height: 40, background: 'var(--bg3)', borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>{Icons.domain(18)}</div>
                                        <div>
                                            <div style={{ color: 'var(--text0)', fontWeight: 800, fontSize: 16 }}>{d.domain_name}</div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                                                <Badge status={d.status} />
                                                <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--text3)' }} />
                                                <span style={{ fontSize: 11, color: 'var(--text2)', fontWeight: 600 }}>{Array.isArray(d.inboxes) ? d.inboxes.length : (d.inboxes || 0)} Active Inboxes</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: 8 }}>
                                        {[
                                            { label: 'SPF', ok: d.spf_verified },
                                            { label: 'DKIM', ok: d.dkim_verified },
                                            { label: 'DMARC', ok: d.dmarc_verified },
                                            { label: 'CNAME (TRK)', ok: d.tracking_verified }
                                        ].map(dns => (
                                            <div key={dns.label} style={{ background: 'var(--bg2)', padding: '6px 12px', borderRadius: 8, border: `1px solid ${dns.ok ? 'var(--green)33' : 'var(--red)33'}`, display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <div style={{ width: 6, height: 6, borderRadius: '50%', background: dns.ok ? 'var(--green)' : 'var(--red)', boxShadow: dns.ok ? '0 0 10px var(--green)' : 'none' }} />
                                                <span style={{ fontSize: 11, fontWeight: 800, color: dns.ok ? 'var(--text1)' : 'var(--text3)' }}>{dns.label}</span>
                                            </div>
                                        ))}
                                    </div>
                                    {d.tracking_domain && (
                                        <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text2)', fontFamily: "var(--font-mono)" }}>
                                            Tracking Domain: <span style={{ color: 'var(--accent)' }}>{d.tracking_domain}</span>
                                        </div>
                                    )}
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 100px)', gap: 16, textAlign: 'center' }}>
                                    {[
                                        { label: 'Reputation', val: `${Math.round((d.reputation_score || 0) * 100)}%`, col: healthColor },
                                        { label: 'Sent Today', val: fmtNum(d.emails_today), col: 'var(--text0)' },
                                        { label: 'Daily Limit', val: fmtNum(d.daily_limit), col: 'var(--text2)' }
                                    ].map(stat => (
                                        <div key={stat.label}>
                                            <div style={{ fontSize: 16, fontWeight: 800, color: stat.col }}>{stat.val}</div>
                                            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', marginTop: 4 }}>{stat.label}</div>
                                        </div>
                                    ))}
                                </div>

                                <div style={{ display: 'flex', gap: 10, marginLeft: 24 }}>
                                    {!allVerified && <Btn size="sm" variant="active" onClick={() => verifyDNS(d.id)} loading={verifying === d.id}>Verify Protocols</Btn>}
                                    {d.tracking_domain && !d.tracking_verified && <Btn size="sm" variant="active" onClick={() => verifyTracking(d.id)} loading={verifyingTrk === d.id}>Verify CNAME</Btn>}
                                    <Btn size="sm" variant="secondary" onClick={() => checkBlacklist(d.id)} loading={checkingBl === d.id}>Blacklist Check</Btn>
                                    <Btn size="sm" variant="danger" onClick={() => delDomain(d.id)}>Decommission</Btn>
                                </div>
                            </div>

                            {allVerified && (
                                <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border)', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20 }}>
                                    {[
                                        { label: 'Bounce Frequency', val: d.bounce_rate, max: 0.05, warn: 0.03 },
                                        { label: 'Spam Complaints', val: d.spam_rate, max: 0.003, warn: 0.001 },
                                        { label: 'Auth Failures', val: d.dkim_fail_rate, max: 0.01, warn: 0.001 }
                                    ].map(metric => (
                                        <div key={metric.label}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 8 }}>
                                                <span style={{ color: 'var(--text2)', fontWeight: 600 }}>{metric.label}</span>
                                                <span style={{ color: metric.val > metric.warn ? 'var(--red)' : 'var(--green)', fontWeight: 800 }}>{fmtPct(metric.val)}</span>
                                            </div>
                                            <ProgressBar value={metric.val} max={metric.max} color={metric.val > metric.warn ? 'var(--red)' : 'var(--green)'} height={4} />
                                        </div>
                                    ))}
                                </div>
                            )}
                        </Card>
                    );
                })}
            </div>

            <Card style={{ padding: 24 }}>
                <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', marginBottom: 20 }}>Operational Capacity Planning</h3>
                <Table
                    cols={[
                        { label: 'Scale Tier', render: r => <span style={{ fontWeight: 800, color: 'var(--accent)' }}>{r.tier}</span> },
                        { label: 'Domains', key: 'domains' },
                        { label: 'Box/Dom', key: 'inboxes' },
                        { label: 'Msg/Box', key: 'per_inbox' },
                        { label: 'Daily Cap', render: r => <b style={{ color: 'var(--green)' }}>{fmtNum(r.daily)}</b>, align: 'right' },
                        { label: 'Monthly Cap', render: r => <b style={{ color: 'var(--purple)' }}>{r.monthly}</b>, align: 'right' }
                    ]}
                    rows={CAPACITY}
                />
            </Card>

            {modal === 'add' && (
                <Modal title="Onboard Domain" subtitle="Establish cryptographic identity for outreach" onClose={() => setModal(null)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        <Input label="Domain URI" placeholder="outreach.brand.com" value={form.domain_name} onChange={e => setForm({ ...form, domain_name: e.target.value })} />
                        <Input label="Custom Tracking Sub-domain (Optional)" placeholder="link.brand.com" value={form.tracking_domain} onChange={e => setForm({ ...form, tracking_domain: e.target.value })} helper="Point a CNAME record from this sub-domain to your server IP" />
                        <Input label="Aggregate Daily Limit" type="number" value={form.daily_limit} onChange={e => setForm({ ...form, daily_limit: +e.target.value })} />
                        <InfoBox type="info">
                            DNS values will be generated after registration. Ensure you have access to your Registrar's control panel.
                        </InfoBox>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                            <Btn variant="secondary" onClick={() => setModal(null)}>Cancel</Btn>
                            <Btn onClick={addDomain}>Register Domain</Btn>
                        </div>
                    </div>
                </Modal>
            )}
            {blResult && (
                <Modal title={`DNSBL Blacklist Audit — ${blResult.domain}`} subtitle={`Resolved IP: ${blResult.ip || 'None resolved'}`} onClose={() => setBlResult(null)} width={500}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {(blResult.checks || []).map(c => (
                            <div key={c.list} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg0)' }}>
                                <div>
                                    <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 13.5 }}>{c.list}</div>
                                    <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{c.detail}</div>
                                </div>
                                <Badge status={c.listed ? 'error' : 'active'} label={c.listed ? 'LISTED' : 'CLEAN'} />
                            </div>
                        ))}
                    </div>
                </Modal>
            )}
        </Section>
    );
};
