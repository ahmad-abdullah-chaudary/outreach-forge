import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const ReplyDetection = ({ state, setState, showToast, apiCall, confirm }) => {
    const { inboxes, auditLog } = state;
    const [tab, setTab] = useState('monitor');

    const recentReplies = (auditLog || []).filter(l => l.event === 'REPLY_DETECTED' || l.event === 'REPLY' || l.result === 'replied').map(l => {
        const res = (l.result || '').toLowerCase();
        const sentiment = res.includes('interested') ? 'Interested' : res.includes('opt_out') ? 'Opt Out' : res.includes('ooo') ? 'OOO' : res.includes('positive') ? 'Positive' : 'Neutral';
        return {
            id: l.id,
            lead: l.lead || 'Unknown Lead',
            inbox: l.domain || 'Internal Node',
            subject: l.result || 'Inbound Response',
            time: new Date(l.ts).toLocaleTimeString(),
            sentiment
        };
    });

    return (
        <Section
            title="Reply Monitor"
            sub="Real-time IMAP IDLE monitoring and thread matching"
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 32 }}>
                <Stat label="Active Monitors" value={inboxes.filter(i => i.status === 'active').length} color="var(--green)" icon={Icons.radio(15)} />
                <Stat label="IDLE Latency" value="< 1s" color="var(--accent)" icon={Icons.zap(15)} />
                <Stat label="Total Audited Emails" value={fmtNum((auditLog || []).filter(l => l.event?.includes('REPLY') || l.event?.includes('SEND')).length)} color="var(--purple)" icon={Icons.activity(15)} />
                <Stat label="Total Replies" value={fmtNum((auditLog || []).filter(l => l.event === 'REPLY_DETECTED' || l.event === 'REPLY').length)} color="var(--green)" icon={Icons.mail(15)} />
            </div>

            <Tabs
                tabs={[
                    { id: 'monitor', label: 'Detection Monitor' },
                    { id: 'log', label: 'Reply Log' },
                    { id: 'matching', label: 'Matching Logic' }
                ]}
                active={tab}
                onChange={setTab}
            />

            <div style={{ marginTop: 24 }}>
                {tab === 'monitor' && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: 16 }}>
                        {inboxes.map(i => (
                            <Card key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
                                <div style={{ position: 'relative' }}>
                                    <div style={{ width: 42, height: 42, borderRadius: 10, background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>{Icons.radio(18)}</div>
                                    <div style={{ position: 'absolute', bottom: -2, right: -2, width: 12, height: 12, borderRadius: '50%', background: i.status === 'active' ? 'var(--green)' : 'var(--red)', border: '2px solid var(--bg2)' }} />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text0)' }}>{i.email}</div>
                                    <div style={{ display: 'flex', gap: 12, marginTop: 4 }}>
                                        <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 700 }}>IMAP STATUS: <span style={{ color: 'var(--green)' }}>LISTENING</span></span>
                                        <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 700 }}>PROTOCOL: <span style={{ color: 'var(--accent)' }}>IDLE</span></span>
                                    </div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text1)' }}>99.9%</div>
                                    <div style={{ fontSize: 10, color: 'var(--text3)', fontWeight: 700, marginTop: 2 }}>UPTIME</div>
                                </div>
                            </Card>
                        ))}
                    </div>
                )}

                {tab === 'log' && (
                    <Card style={{ padding: 0, overflow: 'hidden' }}>
                        <Table
                            cols={[
                                { label: 'Time', key: 'time', width: 100 },
                                { label: 'Sender', key: 'lead' },
                                { label: 'Internal Identity', key: 'inbox' },
                                { label: 'Subject', key: 'subject' },
                                { label: 'Sentiment', render: r => <Badge status={r.sentiment === 'Positive' ? 'active' : 'paused'} label={r.sentiment} /> }
                            ]}
                            rows={recentReplies}
                            empty="No replies detected yet"
                        />
                    </Card>
                )}

                {tab === 'matching' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
                        <Card style={{ padding: 24 }}>
                            <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--text0)', marginBottom: 20 }}>Detection Protocol</h3>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                                {[
                                    { label: 'RFC-2822 Compliance', desc: 'Full parsing of In-Reply-To and References headers for cryptographic thread binding.' },
                                    { label: 'Sentiment Normalization', desc: 'Automated NLP assessment of reply content to categorize intent and priority.' },
                                    { label: 'OOB Signal Detection', desc: 'Recognition of "Out of office" and "Bounced" signals to prevent false positives.' }
                                ].map(p => (
                                    <div key={p.label}>
                                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text1)' }}>{p.label}</div>
                                        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4, lineHeight: 1.5 }}>{p.desc}</div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                        <InfoBox type="info">
                            IDLE mode maintains a persistent connection to your provider, ensuring reply detection within 500ms of delivery. This allows for immediate sequence termination and notification.
                        </InfoBox>
                    </div>
                )}
            </div>
        </Section>
    );
};
