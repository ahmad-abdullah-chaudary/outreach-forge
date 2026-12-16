import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const QueueMonitor = ({ state, showToast, confirm, apiCall }) => {
    const { settings } = state;
    const [queues, setQueues] = useState({
        email_send: { label: 'Transmission Queue', color: 'var(--accent2)', priority: 'High', workers: 5, pending: 0, processing: 0, failed: 0, status: 'active' },
        inbox_monitor: { label: 'IMAP IDLE Monitor', color: 'var(--yellow)', priority: 'High', workers: 1, pending: 0, processing: 1, failed: 0, status: 'active' },
    });

    const [delayMin, setDelayMin] = useState(settings.inter_email_delay_min || 30);
    const [delayMax, setDelayMax] = useState(settings.inter_email_delay_max || 120);
    const [backoff, setBackoff] = useState(settings.smtp_backoff || [1, 5, 15, 60]);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const res = await fetch(`${BASE_URL}/api/queue/stats`);
                const data = await res.json();
                if (res.ok) {
                    setQueues(prev => ({
                        ...prev,
                        email_send: {
                            ...prev.email_send,
                            pending: data.waiting || 0,
                            processing: data.active || 0,
                            failed: data.failed || 0,
                            status: (data.paused > 0) ? 'paused' : 'active'
                        }
                    }));
                }
            } catch (e) {
                console.error('Failed to fetch queue stats');
            }
        };
        fetchStats();
        const t = setInterval(fetchStats, 4000);
        return () => clearInterval(t);
    }, []);

    const saveQueueConfig = async () => {
        setSaving(true);
        try {
            await apiCall('/settings', 'POST', {
                ...settings,
                inter_email_delay_min: delayMin,
                inter_email_delay_max: delayMax,
                smtp_backoff: backoff
            });
            showToast('Queue configuration saved successfully');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            console.error("Failed to save queue config:", e);
            showToast('Failed to save queue configuration', 'error');
        }
        setSaving(false);
    };

    const clearFailed = async (key) => {
        try {
            await apiCall('/queue/clear-failed', 'POST', { queue: key });
            showToast('Failed jobs cleared and moved to retry state');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const toggleQueue = async (key) => {
        const action = queues[key].status === 'active' ? 'pause' : 'resume';
        try {
            await apiCall(`/queue/${action}`, 'POST', { queue: key });
            showToast(`Queue ${key} ${action}d successfully`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const totalPending = Object.values(queues).reduce((a, q) => a + q.pending, 0);
    const totalProcessing = Object.values(queues).reduce((a, q) => a + q.processing, 0);
    const totalFailed = Object.values(queues).reduce((a, q) => a + q.failed, 0);

    return (
        <Section title="Job Queue" sub="BullMQ + Redis (AOF persistence required). Live updates every 4s.">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14, marginBottom: 20 }}>
                <Stat label="Total Pending" value={fmtNum(totalPending)} color="var(--accent2)" icon={Icons.queue(15)} />
                <Stat label="Processing" value={totalProcessing} color="var(--green)" icon={Icons.zap(15)} />
                <Stat label="Failed" value={totalFailed} color={totalFailed > 0 ? 'var(--red)' : 'var(--text2)'} icon={Icons.x(15)} />
                <Stat label="Worker Status" value={`${settings.queue_concurrency || 5} Workers`} color="var(--green)" icon={Icons.activity(15)} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
                {Object.entries(queues).map(([key, q]) => {
                    const total = q.pending + q.processing + q.failed;
                    return (
                        <Card key={key}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                                <div style={{ width: 10, height: 10, borderRadius: '50%', background: q.status === 'paused' ? 'var(--red)' : q.color, flexShrink: 0, boxShadow: `0 0 8px ${q.status === 'paused' ? 'var(--red)' : q.color}88` }} />
                                <div style={{ flex: 1, minWidth: 160 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                        <span style={{ color: 'var(--text0)', fontWeight: 700, fontSize: 13 }}>{q.label}</span>
                                        <span style={{ padding: '2px 8px', background: 'var(--bg1)', color: 'var(--text2)', borderRadius: 4, fontSize: 10, fontWeight: 600 }}>Priority: {q.priority}</span>
                                        <span style={{ padding: '2px 8px', background: 'var(--bg1)', color: 'var(--text2)', borderRadius: 4, fontSize: 10 }}>Workers: {q.workers}</span>
                                        {q.status === 'paused' && <span style={{ padding: '2px 8px', background: 'var(--red)22', color: 'var(--red)', borderRadius: 4, fontSize: 10, fontWeight: 800 }}>PAUSED</span>}
                                    </div>
                                    <div style={{ height: 5, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                                        <div style={{ display: 'flex', height: '100%' }}>
                                            <div style={{ width: `${total > 0 ? q.processing / total * 100 : 0}%`, background: q.color, transition: 'width .5s' }} />
                                            <div style={{ width: `${total > 0 ? q.pending / total * 100 : 0}%`, background: q.color + '44' }} />
                                            <div style={{ width: `${total > 0 ? q.failed / total * 100 : 0}%`, background: 'var(--red)' }} />
                                        </div>
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: 20, textAlign: 'center' }}>
                                    {[['Pending', q.pending, 'var(--text2)'], ['Processing', q.processing, q.color], ['Failed', q.failed, q.failed > 0 ? 'var(--red)' : 'var(--text3)']].map(([l, v, c]) => (
                                        <div key={l}><div style={{ fontSize: 20, fontWeight: 700, color: c, fontFamily: "var(--font-mono)" }}>{fmtNum(v)}</div><div style={{ color: 'var(--text2)', fontSize: 11 }}>{l}</div></div>
                                    ))}
                                </div>
                                <div style={{ display: 'flex', gap: 8 }}>
                                    {q.failed > 0 && <Btn size="sm" variant="danger" onClick={() => clearFailed(key)}>Clear Failed</Btn>}
                                    <Btn size="sm" variant={q.status === 'paused' ? 'active' : 'secondary'} onClick={() => toggleQueue(key)}>{q.status === 'paused' ? 'Resume' : 'Pause'}</Btn>
                                </div>
                            </div>
                        </Card>
                    );
                })}
            </div>

            {/* Rate & delay config */}
            <Card>
                <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 16 }}>Rate Limiting & Delay Configuration</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                    <div>
                        <div style={{ marginBottom: 16 }}>
                            <label style={{ display: 'block', color: 'var(--text1)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: .8, marginBottom: 8 }}>Inter-Email Delay Range</label>
                            <div style={{ display: 'flex', gap: 12 }}>
                                <Input label="Min (seconds)" type="number" min={10} max={delayMax} value={delayMin} onChange={e => setDelayMin(+e.target.value)} wrapStyle={{ flex: 1, marginBottom: 0 }} />
                                <Input label="Max (seconds)" type="number" min={delayMin} max={600} value={delayMax} onChange={e => setDelayMax(+e.target.value)} wrapStyle={{ flex: 1, marginBottom: 0 }} />
                            </div>
                            <div style={{ color: 'var(--text2)', fontSize: 12, marginTop: 8 }}>Random delay applied: <b style={{ color: 'var(--accent)', fontFamily: "var(--font-mono)" }}>{delayMin}–{delayMax}s</b> between each email</div>
                        </div>
                        <InfoBox type="info">Random delays mimic human sending patterns and reduce spam score detection by receiving mail servers.</InfoBox>
                    </div>
                    <div>
                        <div style={{ color: 'var(--text1)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: .8, marginBottom: 10 }}>SMTP Error Backoff (minutes)</div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginBottom: 12 }}>
                            {backoff.map((v, i) => (
                                <div key={i}>
                                    <div style={{ color: 'var(--text2)', fontSize: 11, marginBottom: 4 }}>Attempt {i + 1}</div>
                                    <input type="number" min={1} value={v} onChange={e => setBackoff(b => b.map((x, j) => j === i ? +e.target.value : x))} style={{ width: '100%', background: 'var(--bg1)', border: '1px solid var(--border2)', borderRadius: 6, padding: '8px', color: 'var(--text0)', fontSize: 13, outline: 'none', textAlign: 'center' }} />
                                </div>
                            ))}
                        </div>
                        <div style={{ color: 'var(--text2)', fontSize: 12 }}>After attempt 4 — permanent failure, move to dead letter queue</div>
                    </div>
                </div>
                <div style={{ marginTop: 16 }}><Btn onClick={saveQueueConfig} loading={saving}>Save Configuration</Btn></div>
            </Card>
        </Section>
    );
};
