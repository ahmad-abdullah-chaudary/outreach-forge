import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Deliverability = ({ state, setState, showToast, confirm, apiCall }) => {
    const { domains, inboxes } = state;
    const [ptInboxId, setPtInboxId] = useState('');
    const [ptRunning, setPtRunning] = useState(false);
    const [ptResult, setPtResult] = useState(null);

    const runPlacementTest = async () => {
        setPtRunning(true);
        try {
            const res = await apiCall('/deliverability/placement-test', 'POST', {
                inboxId: ptInboxId || undefined
            });
            setPtResult(res);
            showToast(`Placement Score: ${res.placementScore}% Primary`, res.placementScore >= 80 ? 'success' : 'warning');
        } catch (e) { }
        setPtRunning(false);
    };

    const overrideDomain = async (domain) => {
        const ok = await confirm({
            title: 'Override Domain Lock',
            message: `Restore ${domain.domain_name} to active status and reset its bounce counter?`,
            confirmLabel: 'Restore Domain',
            variant: 'warning',
        });
        if (!ok) return;
        try {
            await apiCall(`/domains/${domain.id}`, 'PATCH', {
                status: 'active',
                reputation_score: Math.max(domain.reputation_score || 0.75, 0.75),
                bounce_rate: 0,
                spam_rate: 0,
            });
            showToast(`${domain.domain_name} restored to active`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const THRESHOLDS = [
        { metric: 'Bounce Frequency', warn: 0.03, pause: 0.05, action: 'Auto-throttle volume', icon: Icons.shield(18) },
        { metric: 'Spam Complaint Rate', warn: 0.001, pause: 0.003, action: 'Critical pause & alert', icon: Icons.alert(18) },
        { metric: 'Auth Protocols (DKIM)', warn: 0.001, pause: 0.01, action: 'Immediate isolation', icon: Icons.key(18) },
        { metric: 'Reputation Score', warn: 0.7, pause: 0.5, action: 'Retire protocol', icon: Icons.chart(18), inverse: true }
    ];

    return (
        <Section
            title="Deliverability"
            sub="Domain reputation thresholds, inbox placement testing, and lock overrides"
            action={
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Select
                        value={ptInboxId}
                        onChange={e => setPtInboxId(e.target.value)}
                        style={{ marginBottom: 0, width: 220, fontSize: 12 }}
                        options={[
                            { value: '', label: 'Auto-pick Sender Inbox' },
                            ...(inboxes || []).map(i => ({ value: i.id, label: i.email }))
                        ]}
                    />
                    <Btn onClick={runPlacementTest} loading={ptRunning} icon={Icons.shield(14)}>
                        Run Placement Test
                    </Btn>
                </div>
            }
        >
            {ptResult && (
                <Card style={{ padding: 20, marginBottom: 24, border: '1px solid var(--accent)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                        <div>
                            <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text0)' }}>
                                Inbox Placement Report — {ptResult.sender}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
                                Token: {ptResult.token}
                            </div>
                        </div>
                        <div style={{ fontSize: 22, fontWeight: 800, color: ptResult.placementScore >= 80 ? 'var(--green)' : 'var(--yellow)' }}>
                            {ptResult.placementScore}% Primary
                        </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
                        {(ptResult.checks || []).map(c => (
                            <div key={c.seedEmail} style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div>
                                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text0)' }}>{c.seedEmail}</div>
                                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>{c.provider}</div>
                                </div>
                                <Chip color={c.placement === 'Primary' ? 'var(--green)' : c.placement === 'Spam' ? 'var(--red)' : 'var(--yellow)'}>
                                    {c.placement}
                                </Chip>
                            </div>
                        ))}
                    </div>
                </Card>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20, marginBottom: 32 }}>
                <Stat label="Critical Alerts" value={domains.filter(d => d.bounce_rate > 0.05 || d.reputation_score < 0.5).length} color="var(--red)" icon={Icons.target(15)} />
                <Stat label="Warnings Active" value={domains.filter(d => d.bounce_rate > 0.03 && d.bounce_rate <= 0.05).length} color="var(--yellow)" icon={Icons.alert(15)} />
                <Stat label="Average Reputation" value={`${Math.round(domains.reduce((a, b) => a + (b.reputation_score || 0), 0) / (domains.length || 1) * 100)}%`} color="var(--green)" icon={Icons.trendingUp(15)} />
                <Stat label="Nodes Monitored" value={inboxes.length} color="var(--accent)" icon={Icons.shield(15)} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 24, marginBottom: 32 }}>
                <Card style={{ padding: 24 }}>
                    <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', marginBottom: 20 }}>Operational Thresholds</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        {THRESHOLDS.map(t => (
                            <div key={t.metric} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 16px', background: 'var(--bg3)', borderRadius: 12, border: '1px solid var(--border)' }}>
                                <div style={{ fontSize: 20 }}>{t.icon}</div>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text1)' }}>{t.metric}</div>
                                    <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{t.action}</div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--yellow)' }}>Warn: {t.inverse ? `>${Math.round(t.warn * 100)}%` : fmtPct(t.warn)}</div>
                                    <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--red)', marginTop: 2 }}>Pause: {t.inverse ? `>${Math.round(t.pause * 100)}%` : fmtPct(t.pause)}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                </Card>

                <Card style={{ padding: 24, marginBottom: 32 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                        <div>
                            <h3 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text0)', margin: 0 }}>Inbox Health Heatmap</h3>
                            <p style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Real-time health visualization of all {inboxes.length} active transmitter nodes.</p>
                        </div>
                        <div style={{ display: 'flex', gap: 16 }}>
                            {[
                                { label: 'Healthy', color: 'var(--green)' },
                                { label: 'Warning', color: 'var(--yellow)' },
                                { label: 'Critical/Locked', color: 'var(--red)' }
                            ].map(l => (
                                <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <div style={{ width: 10, height: 10, borderRadius: '50%', background: l.color }} />
                                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text2)' }}>{l.label}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(24px, 1fr))',
                        gap: 6,
                        padding: 4
                    }}>
                        {inboxes.map((i, idx) => {
                            const score = i.health_score || 0.9;
                            const isLocked = i.status === 'retired' || i.status === 'autolocked' || i.status === 'error';
                            const isWarming = i.status === 'warming';

                            let color = 'var(--green)';
                            if (isLocked || score < 0.5) color = 'var(--red)';
                            else if (isWarming || score < 0.8) color = 'var(--yellow)';

                            return (
                                <div
                                    key={i.id}
                                    className="glow-on-hover"
                                    style={{
                                        aspectRatio: '1',
                                        background: color,
                                        borderRadius: 4,
                                        opacity: 0.7 + (score * 0.3),
                                        boxShadow: `0 0 10px ${color}22`,
                                        cursor: 'help',
                                        transition: 'transform 0.2s',
                                        position: 'relative'
                                    }}
                                    title={`Inbox: ${i.email}\nStatus: ${i.status}\nHealth: ${Math.round(score * 100)}%\nSent Today: ${i.sent_today || 0}`}
                                    onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.2)'}
                                    onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
                                >
                                    {isLocked && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, pointerEvents: 'none' }}>×</div>}
                                </div>
                            );
                        })}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24, fontSize: 10, fontWeight: 800, color: 'var(--text3)', letterSpacing: 1 }}>
                        <span>ACTIVE NODE CAPACITY</span>
                        <span>ESTIMATED HOURLY CAPACITY: {fmtNum(inboxes.filter(i => i.health_score > 0.8).length * 40)} MSG/HR</span>
                    </div>
                </Card>
            </div>

            <Card style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ fontSize: 14, fontWeight: 800, color: 'var(--text0)', margin: 0 }}>Active Intervention Log</h3>
                    <div style={{ background: 'var(--green)22', color: 'var(--green)', padding: '4px 10px', borderRadius: 6, fontSize: 10, fontWeight: 800, letterSpacing: 1 }}>AUTOPILOT ENGAGED</div>
                </div>
                <div style={{ padding: '8px 0' }}>
                    {domains.filter(d => d.bounce_rate > 0.02 || d.reputation_score < 0.8).map(d => (
                        <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '16px 24px', borderBottom: '1px solid var(--border)' }}>
                            <div style={{ width: 36, height: 36, background: 'var(--bg3)', borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>{Icons.shield(16)}</div>
                            <div style={{ flex: 1 }}>
                                <div style={{ color: 'var(--text1)', fontSize: 13, fontWeight: 700 }}>{d.domain_name} — Automatic remediation active</div>
                                <div style={{ color: 'var(--text3)', fontSize: 11, marginTop: 4 }}>Anomaly detected in node reputation ({Math.round(d.reputation_score * 100)}%). Protocols shifted to conservative transmission mode.</div>
                            </div>
                            <Btn size="sm" variant="secondary" onClick={() => overrideDomain(d)}>Override</Btn>
                        </div>
                    ))}
                    {domains.filter(d => d.bounce_rate > 0.02 || d.reputation_score < 0.8).length === 0 && (
                        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>
                            No active interventions. All infrastructure nodes are operating within secure delivery parameters.
                        </div>
                    )}
                </div>
            </Card>
        </Section>
    );
};
