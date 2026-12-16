import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Analytics = ({ state }) => {
    const { campaigns, domains, leads, auditLog } = state;
    const [range, setRange] = useState('7D');
    const [searchTerm, setSearchTerm] = useState('');

    const stats = useMemo(() => {
        const totalSent = campaigns.reduce((acc, c) => acc + (c.sent || 0), 0);
        const totalReplied = campaigns.reduce((acc, c) => acc + (c.replied || 0), 0);
        const totalBounced = campaigns.reduce((acc, c) => acc + (c.bounced || 0), 0);
        const totalOpens = campaigns.reduce((acc, c) => acc + (c.opens || 0), 0);

        return {
            sent: totalSent,
            replies: totalSent > 0 ? (totalReplied / totalSent * 100).toFixed(1) + '%' : '0%',
            opens: totalSent > 0 ? (totalOpens / totalSent * 100).toFixed(1) + '%' : '0%',
            bounces: totalSent > 0 ? (totalBounced / totalSent * 100).toFixed(1) + '%' : '0%'
        };
    }, [campaigns]);

    const trendData = useMemo(() => {
        const now = new Date();
        if (range === '24H') {
            const hours = Array.from({ length: 12 }, (_, i) => {
                const start = new Date(now.getTime() - (11 - i) * 2 * 3600000);
                const end = new Date(start.getTime() + 2 * 3600000);
                const logs = (auditLog || []).filter(l => {
                    const t = l.ts ? new Date(l.ts).getTime() : 0;
                    return t >= start.getTime() && t < end.getTime();
                });
                return {
                    key: `${start.getHours()}h`,
                    label: `${start.getHours()}h`,
                    sends: logs.filter(l => l.event === 'SEND').length,
                    replies: logs.filter(l => l.event === 'REPLY_DETECTED' || l.event === 'REPLY').length
                };
            });
            const maxVal = Math.max(1, ...hours.map(c => c.sends));
            return hours.map(c => ({ ...c, sendH: Math.max(6, Math.round((c.sends / maxVal) * 140)), replyH: c.replies > 0 ? Math.max(6, Math.round((c.replies / maxVal) * 140)) : 2 }));
        }

        const totalDays = range === '90D' ? 90 : range === '30D' ? 30 : 7;
        const bucketSize = range === '90D' ? 6 : range === '30D' ? 2 : 1;
        const numBuckets = Math.ceil(totalDays / bucketSize);
        const buckets = Array.from({ length: numBuckets }, (_, i) => {
            const end = new Date(now);
            end.setDate(now.getDate() - (numBuckets - 1 - i) * bucketSize);
            end.setHours(23, 59, 59, 999);
            const start = new Date(end);
            start.setDate(end.getDate() - bucketSize + 1);
            start.setHours(0, 0, 0, 0);
            const logs = (auditLog || []).filter(l => {
                const t = l.ts ? new Date(l.ts).getTime() : 0;
                return t >= start.getTime() && t <= end.getTime();
            });
            return {
                key: start.toISOString().split('T')[0],
                label: totalDays === 7 ? end.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 1) : `${end.getMonth() + 1}/${end.getDate()}`,
                sends: logs.filter(l => l.event === 'SEND').length,
                replies: logs.filter(l => l.event === 'REPLY_DETECTED' || l.event === 'REPLY').length
            };
        });
        const maxVal = Math.max(1, ...buckets.map(c => c.sends));
        return buckets.map(c => ({ ...c, sendH: Math.max(6, Math.round((c.sends / maxVal) * 140)), replyH: c.replies > 0 ? Math.max(6, Math.round((c.replies / maxVal) * 140)) : 2 }));
    }, [auditLog, range]);

    const stepFunnel = useMemo(() => {
        const byStep = new Map();
        (state.sequences || []).forEach(seq => {
            (seq.steps || []).forEach(st => {
                const cur = byStep.get(st.step) || { step: st.step, sends: 0, replies: 0 };
                cur.sends += st.sends || 0;
                cur.replies += st.replies || 0;
                byStep.set(st.step, cur);
            });
        });
        return [...byStep.values()].sort((a, b) => a.step - b.step);
    }, [state.sequences]);

    const healthMetrics = useMemo(() => {
        const avgDomain = domains.length ? domains.reduce((a, d) => a + (d.reputation_score || 0), 0) / domains.length : 0;
        const avgInbox = state.inboxes?.length ? state.inboxes.reduce((a, i) => a + (i.health_score || 0), 0) / state.inboxes.length : 0;
        const dkimSpf = domains.length ? domains.filter(d => d.spf_verified && d.dkim_verified).length / domains.length : 0;
        const totalSent = campaigns.reduce((a, c) => a + (c.sent || 0), 0);
        const totalBounced = campaigns.reduce((a, c) => a + (c.bounced || 0), 0);
        const deliv = totalSent > 0 ? Math.max(0, 1 - totalBounced / totalSent) : 1;
        return [
            { label: 'Domain Reputation', val: avgDomain, color: 'var(--green)' },
            { label: 'Inbox Health Score', val: avgInbox, color: 'var(--accent)' },
            { label: 'Delivery Rate', val: deliv, color: 'var(--purple)' },
            { label: 'DKIM/SPF Coverage', val: dkimSpf, color: 'var(--green)' }
        ];
    }, [domains, state.inboxes, campaigns]);

    return (
        <Section
            title="Analytics"
            sub="Campaign performance, engagement trends, and domain health"
        >
            <div style={{ display: 'flex', gap: 8, marginBottom: 32 }}>
                {['24H', '7D', '30D', '90D'].map(r => (
                    <button key={r} onClick={() => setRange(r)} style={{ padding: '8px 16px', borderRadius: 8, border: range === r ? '1px solid var(--accent)' : '1px solid var(--border)', background: range === r ? 'var(--accent)11' : 'transparent', color: range === r ? 'var(--accent)' : 'var(--text3)', fontWeight: 800, fontSize: 11, cursor: 'pointer', transition: 'all 0.2s' }}>{r}</button>
                ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 32 }}>
                <Stat label="Total Sent" value={fmtNum(stats.sent)} color="var(--accent)" icon={Icons.chart(15)} />
                <Stat label="Reply Rate" value={stats.replies} color="var(--green)" icon={Icons.trendingUp(15)} />
                <Stat label="Open Rate" value={stats.opens} color="var(--purple)" icon={Icons.eye(15)} />
                <Stat label="Bounce Rate" value={stats.bounces} color="var(--red)" icon={Icons.trendingDown(15)} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24, marginBottom: 32 }}>
                <Card style={{ padding: 24 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                        <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', margin: 0 }}>Global Performance Trend</h3>
                        <div style={{ display: 'flex', gap: 16 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, fontWeight: 700, color: 'var(--text3)' }}>
                                <div style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }} /> SENT
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, fontWeight: 700, color: 'var(--text3)' }}>
                                <div style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--green)' }} /> REPLIES
                            </div>
                        </div>
                    </div>
                    <div style={{ height: 200, display: 'flex', alignItems: 'flex-end', gap: 12, paddingBottom: 24 }}>
                        {trendData.map((d, i) => (
                            <div key={d.key} title={`${d.key}: ${d.sends} sent, ${d.replies} replies`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                                <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                                    <div style={{ width: 14, height: d.sendH, background: 'var(--accent)', borderRadius: 4, opacity: 0.35 }} />
                                    <div style={{ width: 14, height: d.replyH, background: 'var(--green)', borderRadius: 4 }} />
                                </div>
                                <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--text3)' }}>{d.label}</span>
                            </div>
                        ))}
                    </div>
                </Card>

                <Card style={{ padding: 24 }}>
                    <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', marginBottom: 24 }}>Reputation Health</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        {healthMetrics.map(m => (
                            <div key={m.label}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800, marginBottom: 8 }}>
                                    <span style={{ color: 'var(--text1)' }}>{m.label}</span>
                                    <span style={{ color: m.color }}>{Math.round(m.val * 100)}%</span>
                                </div>
                                <ProgressBar value={m.val} max={1} color={m.color} height={6} />
                            </div>
                        ))}
                    </div>
                </Card>
            </div>

            <Card style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', margin: 0 }}>Infrastructure Metrics Table</h3>
                    <input
                        type="text"
                        placeholder="Search domains..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg2)', color: 'var(--text1)', fontSize: 13, width: 200 }}
                    />
                </div>
                <Table
                    cols={[
                        { label: 'Domain', key: 'domain_name', render: r => <span style={{ fontWeight: 800 }}>{r.domain_name}</span> },
                        { label: 'Today', render: r => fmtNum(r.emails_today) },
                        { label: 'Bounce', render: r => <span style={{ color: 'var(--red)', fontWeight: 800 }}>{fmtPct(r.bounce_rate)}</span> },
                        {
                            label: 'Reputation', render: r => <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <div style={{ flex: 1 }}><ProgressBar value={r.reputation_score} max={1} color="var(--green)" height={4} /></div>
                                <span style={{ fontSize: 11, fontWeight: 800, width: 30 }}>{Math.round(r.reputation_score * 100)}%</span>
                            </div>
                        }
                    ]}
                    rows={domains.filter(d => !searchTerm || d.domain_name.toLowerCase().includes(searchTerm.toLowerCase()))}
                />
            </Card>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 24 }}>
                <Card style={{ padding: 24 }}>
                    <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', marginBottom: 16 }}>Sequence Step Funnel</h3>
                    {stepFunnel.length === 0 ? (
                        <div style={{ color: 'var(--text3)', fontSize: 13 }}>No sequence step data yet.</div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            {stepFunnel.map(st => {
                                const maxSends = Math.max(1, ...stepFunnel.map(x => x.sends));
                                const replyRate = st.sends > 0 ? (st.replies / st.sends * 100).toFixed(1) : '0.0';
                                return (
                                    <div key={st.step}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                                            <span style={{ color: 'var(--text0)' }}>Step {st.step}</span>
                                            <span style={{ color: 'var(--text2)' }}>{fmtNum(st.sends)} sent · <span style={{ color: 'var(--green)' }}>{fmtNum(st.replies)} replies ({replyRate}%)</span></span>
                                        </div>
                                        <ProgressBar value={st.sends} max={maxSends} color="var(--accent)" height={6} />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>

                <Card style={{ padding: 0, overflow: 'hidden' }}>
                    <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--border)' }}>
                        <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', margin: 0 }}>Per-Inbox Performance</h3>
                    </div>
                    <Table
                        cols={[
                            { label: 'Inbox', render: r => <div><div style={{ fontWeight: 700, fontSize: 12.5 }}>{r.email}</div><div style={{ fontSize: 11, color: 'var(--text3)' }}>{r.provider}</div></div> },
                            { label: 'Today', render: r => `${r.sent_today || 0}/${r.daily_limit || 35}` },
                            { label: 'Replies', render: r => <span style={{ color: 'var(--green)', fontWeight: 700 }}>{fmtNum(r.replied || 0)}</span> },
                            { label: 'Health', render: r => <span style={{ fontWeight: 700 }}>{Math.round((r.health_score || 0) * 100)}%</span> }
                        ]}
                        rows={(state.inboxes || []).slice(0, 10)}
                        empty="No inboxes connected."
                    />
                </Card>
            </div>
        </Section>
    );
};
