import { useMemo } from "react";
import { Badge, Btn, Card, Section, Stat, Table, ProgressBar } from "../components/UI";
import { Icons } from "../components/Icons";
import { fmtNum, fmtPct } from "../utils/constants";

export const Dashboard = ({ state, showToast, clearLogs, onNavigate }) => {
    const { campaigns = [], inboxes = [], domains = [], leads = [], auditLog = [], sentimentLogs = [] } = state;

    const totals = useMemo(() => {
        const stats = campaigns.reduce((acc, c) => ({
            sent: acc.sent + (c.sent || 0),
            replied: acc.replied + (c.replied || 0),
            bounced: acc.bounced + (c.bounced || 0),
            opens: acc.opens + (c.opens || 0),
        }), { sent: 0, replied: 0, bounced: 0, opens: 0 });

        const interested = leads.filter(l => l.category === 'interested' || l.category === 'meeting_booked' || l.category === 'won').length;
        const dailyCap = inboxes.filter(i => i.status === 'active').reduce((s, i) => s + (i.daily_limit || 35), 0);
        const sentToday = inboxes.reduce((s, i) => s + (i.sent_today || 0), 0);

        return { ...stats, interested, dailyCap, sentToday };
    }, [campaigns, leads, inboxes]);

    const weeklyVolume = useMemo(() => {
        const days = Array.from({ length: 7 }, (_, i) => {
            const d = new Date();
            d.setDate(d.getDate() - (6 - i));
            return {
                key: d.toISOString().split('T')[0],
                label: d.toLocaleDateString(undefined, { weekday: 'short' }),
            };
        });
        const counts = days.map(day => {
            const dayLogs = auditLog.filter(l => l.ts && String(l.ts).startsWith(day.key));
            return {
                ...day,
                sent: dayLogs.filter(l => l.event === 'SEND').length,
                replied: dayLogs.filter(l => l.event === 'REPLY_DETECTED' || l.event === 'REPLY').length,
            };
        });
        const maxVal = Math.max(1, ...counts.map(c => c.sent));
        return counts.map(c => ({ ...c, pct: Math.round((c.sent / maxVal) * 100) }));
    }, [auditLog]);

    const downloadReport = () => {
        const headers = ["Campaign", "Status", "Sent", "Replied", "Bounced", "Interested"];
        const rows = campaigns.map(c => {
            const interested = leads.filter(l => l.campaignId === c.id && (l.category === 'interested' || l.category === 'meeting_booked')).length;
            return [c.name, c.status, c.sent, c.replied, c.bounced, interested];
        });
        const csvContent = [headers, ...rows].map(e => e.join(",")).join("\n");
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `outreach_report_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('Campaign report exported');
    };

    const replyRate = totals.sent > 0 ? totals.replied / totals.sent : 0;
    const bounceRate = totals.sent > 0 ? totals.bounced / totals.sent : 0;

    return (
        <Section
            title="Overview"
            sub="Sending volume, reply pipeline, and infrastructure health"
            action={
                <>
                    <Btn variant="secondary" size="sm" icon={Icons.download(14)} onClick={downloadReport}>Export CSV</Btn>
                    <Btn size="sm" icon={Icons.plus(14)} onClick={() => onNavigate?.('campaigns')}>New Campaign</Btn>
                </>
            }
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 22 }}>
                <Stat label="Emails Sent" value={fmtNum(totals.sent)} sub={`${fmtNum(totals.sentToday)} / ${fmtNum(totals.dailyCap)} today`} icon={Icons.mail(14)} color="var(--text0)" />
                <Stat label="Reply Rate" value={fmtPct(replyRate)} sub={`${fmtNum(totals.replied)} total replies`} icon={Icons.inbox(14)} color="var(--green)" />
                <Stat label="Positive Leads" value={fmtNum(totals.interested)} sub={`${fmtNum(leads.length)} total leads`} icon={Icons.sparkles(14)} color="var(--accent)" />
                <Stat label="Bounce Rate" value={fmtPct(bounceRate)} sub={`${fmtNum(totals.bounced)} bounced`} icon={Icons.shield(14)} color={bounceRate > 0.05 ? "var(--red)" : "var(--text0)"} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 18, marginBottom: 22 }}>
                <Card>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                        <div>
                            <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text0)', margin: 0 }}>7-Day Send Volume</h3>
                            <p style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 2 }}>Outbound emails & detected replies</p>
                        </div>
                        <div style={{ display: 'flex', gap: 14, fontSize: 11.5, color: 'var(--text2)', fontWeight: 600 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }} /> Sent
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--green)' }} /> Replies
                            </span>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', height: 175, paddingTop: 12 }}>
                        {weeklyVolume.map((day, idx) => (
                            <div key={day.key} title={`${day.key}: ${day.sent} sent, ${day.replied} replies`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                                <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text2)', fontFamily: 'var(--font-mono)' }}>
                                    {day.sent > 0 ? fmtNum(day.sent) : ''}
                                </div>
                                <div style={{ width: '100%', height: 120, display: 'flex', alignItems: 'flex-end', gap: 3, justifyContent: 'center' }}>
                                    <div style={{
                                        width: '48%',
                                        height: `${Math.max(4, day.pct)}%`,
                                        background: idx === 6 ? 'var(--accent)' : '#bfdbfe',
                                        borderRadius: '4px 4px 2px 2px',
                                        transition: 'height 0.4s ease',
                                    }} />
                                    {day.replied > 0 && (
                                        <div style={{
                                            width: '26%',
                                            height: `${Math.max(6, Math.min(100, Math.round((day.replied / Math.max(1, day.sent)) * 100)))}%`,
                                            background: 'var(--green)',
                                            borderRadius: '4px 4px 2px 2px',
                                        }} />
                                    )}
                                </div>
                                <span style={{ fontSize: 11, fontWeight: 600, color: idx === 6 ? 'var(--text0)' : 'var(--text2)' }}>{day.label}</span>
                            </div>
                        ))}
                    </div>
                </Card>

                <Card>
                    <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text0)', margin: '0 0 16px' }}>Infrastructure Readiness</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        {[
                            { label: 'Active Email Accounts', val: inboxes.filter(i => i.status === 'active').length, total: inboxes.length, color: 'var(--accent)' },
                            { label: 'Verified Domains', val: domains.filter(d => d.spf_verified && d.dkim_verified && d.dmarc_verified).length, total: domains.length, color: 'var(--green)' },
                            { label: 'Warmup Graduated', val: inboxes.filter(i => i.warmup_complete).length, total: inboxes.length, color: 'var(--purple)' },
                            { label: 'Active Campaigns', val: campaigns.filter(c => c.status === 'active').length, total: campaigns.length, color: 'var(--accent2)' },
                        ].map(item => (
                            <div key={item.label}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}>
                                    <span style={{ color: 'var(--text1)', fontWeight: 500 }}>{item.label}</span>
                                    <span style={{ color: 'var(--text0)', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{item.val}/{item.total}</span>
                                </div>
                                <ProgressBar value={item.val} max={item.total} color={item.color} height={5} />
                            </div>
                        ))}
                    </div>
                </Card>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
                <Card style={{ padding: 0, overflow: 'hidden' }}>
                    <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text0)', margin: 0 }}>Recent Activity</h3>
                        <Btn variant="ghost" size="sm" onClick={clearLogs}>Clear</Btn>
                    </div>
                    <div style={{ maxHeight: 340, overflow: 'auto' }}>
                        {auditLog.slice(0, 15).map((row) => (
                            <div key={row.id} className="of-tr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '11px 20px', borderBottom: '1px solid var(--border)' }}>
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ color: 'var(--text0)', fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {row.event} {row.lead || row.domain ? `· ${row.lead || row.domain}` : ''}
                                    </div>
                                    <div style={{ color: 'var(--text2)', fontSize: 11.5, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {row.result}
                                    </div>
                                </div>
                                <span style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                                    {new Date(row.ts).toLocaleTimeString()}
                                </span>
                            </div>
                        ))}
                        {auditLog.length === 0 && (
                            <div style={{ padding: 36, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>No activity recorded yet.</div>
                        )}
                    </div>
                </Card>

                <Card style={{ padding: 0, overflow: 'hidden' }}>
                    <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text0)', margin: 0 }}>Recent Replies</h3>
                        <Btn variant="ghost" size="sm" onClick={() => onNavigate?.('unibox')}>Open Unibox</Btn>
                    </div>
                    <div style={{ maxHeight: 340, overflow: 'auto' }}>
                        {sentimentLogs.slice(0, 10).map((log) => (
                            <div key={log.id} className="of-tr" style={{ padding: '12px 20px', borderBottom: '1px solid var(--border)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                    <Badge status={log.category} label={log.category.replace('_', ' ')} />
                                    <span style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'var(--font-mono)' }}>{new Date(log.ts).toLocaleTimeString()}</span>
                                </div>
                                <div style={{ color: 'var(--text1)', fontSize: 12.5, lineHeight: 1.45 }}>
                                    {log.text.length > 130 ? log.text.substring(0, 130) + '...' : log.text}
                                </div>
                            </div>
                        ))}
                        {sentimentLogs.length === 0 && (
                            <div style={{ padding: 36, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>No replies captured yet.</div>
                        )}
                    </div>
                </Card>
            </div>
        </Section>
    );
};
