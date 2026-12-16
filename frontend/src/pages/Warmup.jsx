import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Warmup = ({ state, setState, showToast, apiCall }) => {
    const { inboxes } = state;
    const [tab, setTab] = useState('inboxes');
    const [seeds, setSeeds] = useState([]);
    const [newSeed, setNewSeed] = useState('');
    const [runningNow, setRunningNow] = useState(false);

    useEffect(() => {
        apiCall('/warmup/seeds', 'GET').then(r => setSeeds(r.seeds || [])).catch(() => {});
    }, [apiCall]);

    const saveSeeds = async (updated) => {
        try {
            await apiCall('/warmup/seeds', 'POST', { seeds: updated });
            setSeeds(updated);
            showToast('Warmup seed pool updated');
        } catch (e) { }
    };

    const runWarmupNow = async () => {
        setRunningNow(true);
        try {
            await apiCall('/warmup/run-now', 'POST');
            showToast('Warmup & IMAP spam-rescue cycle triggered');
        } catch (e) { }
        setRunningNow(false);
    };

    const SCHEDULE = [
        { days: 'Day 1–3', send: 5, replies: '3–4', actions: 'Replies + mark important', pct: 14 },
        { days: 'Day 4–7', send: 10, replies: '7–8', actions: 'Replies + forward threads', pct: 33 },
        { days: 'Day 8–14', send: 20, replies: '15+', actions: 'Replies + remove from spam', pct: 57 },
        { days: 'Day 15–20', send: 30, replies: '20+', actions: 'Full engagement simulation', pct: 86 },
        { days: 'Day 21+', send: 35, replies: '25+', actions: 'Full capacity / normal operation', pct: 100 },
    ];

    const advanceDay = async (id) => {
        const inbox = inboxes.find(i => i.id === id);
        if (!inbox) return;

        const nextDay = Math.min((inbox.warmup_day || 0) + 1, 25);
        const nextHealth = Math.min(1.0, (inbox.health_score || 0.1) + 0.04);
        const graduated = nextDay >= 21;
        const nextLimit = nextDay >= 21 ? 35 : nextDay >= 15 ? 30 : nextDay >= 8 ? 20 : nextDay >= 4 ? 10 : 5;

        try {
            await apiCall(`/inboxes/${id}`, 'PATCH', {
                warmup_day: nextDay,
                health_score: nextHealth,
                warmup_complete: graduated,
                status: graduated ? 'active' : 'warming',
                daily_limit: nextLimit
            });
            showToast('Warmup progress saved to database');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            showToast('Failed to save warmup progress', 'error');
        }
    };

    const toggleWarmupStatus = async (inbox) => {
        const nextStatus = inbox.status === 'warming' ? 'paused' : 'warming';
        try {
            await apiCall(`/inboxes/${inbox.id}`, 'PATCH', { status: nextStatus });
            showToast(`Warmup ${nextStatus === 'warming' ? 'resumed' : 'paused'}`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            showToast('Failed to toggle warmup status', 'error');
        }
    };

    const startWarmup = async (id) => {
        try {
            await apiCall(`/inboxes/${id}`, 'PATCH', {
                status: 'warming',
                warmup_day: 0,
                warmup_complete: false,
                health_score: 0.1,
                daily_limit: 5
            });
            showToast('Warmup initiated for this identity');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            showToast('Failed to start warmup', 'error');
        }
    };

    const warmingInboxes = inboxes.filter(i => !i.warmup_complete);
    const warmedInboxes = inboxes.filter(i => i.warmup_complete);

    return (
        <Section title="Inbox Warmup" sub="Automated 20-day P2P ramp-up with IMAP spam-rescue. Reply target: >80%." action={<Btn size="sm" variant="secondary" loading={runningNow} onClick={runWarmupNow}>Run Warmup Now</Btn>}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14, marginBottom: 20 }}>
                <Stat label="Warming Inboxes" value={warmingInboxes.length} color="var(--yellow)" />
                <Stat label="Fully Warmed" value={warmedInboxes.length} color="var(--green)" />
                <Stat label="Pool Size" value={inboxes.length} sub="Minimum: 20" color={inboxes.length >= 20 ? 'var(--green)' : 'var(--red)'} />
                <Stat label="Target Reply Rate" value=">80%" color="var(--purple)" />
            </div>

            <Tabs tabs={[{ id: 'inboxes', label: 'Inbox Status' }, { id: 'schedule', label: 'Warmup Schedule' }, { id: 'seeds', label: `Seed Pool (${seeds.length})` }, { id: 'network', label: 'Network Config' }]} active={tab} onChange={setTab} />
            <div style={{ marginTop: 16 }}>

                {tab === 'inboxes' && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 14 }}>
                        {inboxes.map(i => (
                            <Card key={i.id}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                                    <div>
                                        <div style={{ color: 'var(--text0)', fontWeight: 700, fontSize: 13 }}>{i.display_name}</div>
                                        <div style={{ color: 'var(--text2)', fontSize: 11, fontFamily: "var(--font-mono)" }}>{i.email}</div>
                                    </div>
                                    <Badge status={i.warmup_complete ? 'active' : 'warming'} label={i.warmup_complete ? 'Warmed' : 'Warming'} />
                                </div>
                                <div style={{ marginBottom: 12 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                                        <span style={{ color: 'var(--text2)', fontSize: 12 }}>Day {i.warmup_day} / 21</span>
                                        <span style={{ color: i.warmup_complete ? 'var(--green)' : 'var(--yellow)', fontSize: 12, fontWeight: 700 }}>{i.warmup_complete ? '✓ Complete' : `${Math.round(i.warmup_day / 21 * 100)}%`}</span>
                                    </div>
                                    <ProgressBar value={i.warmup_day} max={21} color={i.warmup_complete ? 'var(--green)' : 'var(--yellow)'} height={6} />
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginBottom: 12 }}>
                                    {[['Limit/Day', i.daily_limit, 'var(--accent2)'], ['Health %', Math.round(i.health_score * 100), i.health_score > .7 ? 'var(--green)' : i.health_score > .4 ? 'var(--yellow)' : 'var(--red)'], ['Sent Today', i.sent_today, 'var(--text1)']].map(([l, v, c]) => (
                                        <div key={l} style={{ background: 'var(--bg1)', borderRadius: 7, padding: '7px', textAlign: 'center' }}>
                                            <div style={{ fontSize: 15, fontWeight: 700, color: c, fontFamily: "var(--font-mono)" }}>{v}</div>
                                            <div style={{ color: 'var(--text2)', fontSize: 10 }}>{l}</div>
                                        </div>
                                    ))}
                                </div>
                                <div style={{ display: 'flex', gap: 8 }}>
                                    {!i.warmup_complete ? (
                                        <>
                                            <Btn size="sm" variant="secondary" onClick={() => advanceDay(i.id)} style={{ flex: 1 }}>Simulate Day</Btn>
                                            <Btn size="sm" variant="ghost" onClick={() => toggleWarmupStatus(i)}>{i.status === 'warming' ? 'Pause' : 'Resume'}</Btn>
                                        </>
                                    ) : (
                                        <>
                                            <div style={{ color: 'var(--green)', fontSize: 12, fontWeight: 600, flex: 1, display: 'flex', alignItems: 'center' }}>✓ Ready for campaign use</div>
                                            <Btn size="sm" variant="ghost" onClick={() => startWarmup(i.id)}>Restart Warmup</Btn>
                                        </>
                                    )}
                                </div>
                            </Card>
                        ))}
                    </div>
                )}

                {tab === 'schedule' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>Default Warmup Schedule (20-day ramp)</div>
                        <Table
                            cols={[
                                { key: 'days', label: 'Period', render: r => <span style={{ fontWeight: 700, color: 'var(--accent)', fontFamily: "var(--font-mono)" }}>{r.days}</span> },
                                { key: 'send', label: 'Emails/Day', render: r => <span style={{ color: 'var(--green)', fontWeight: 700, fontFamily: "var(--font-mono)" }}>{r.send}</span> },
                                { key: 'replies', label: 'Expected Replies', render: r => <span style={{ color: 'var(--accent2)', fontFamily: "var(--font-mono)" }}>{r.replies}</span> },
                                { key: 'actions', label: 'Warmup Actions', render: r => <span style={{ fontSize: 12 }}>{r.actions}</span> },
                                { key: 'pct', label: 'Capacity %', render: r => <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ProgressBar value={r.pct} max={100} color="var(--yellow)" height={4} /><span style={{ color: 'var(--text2)', fontSize: 12, whiteSpace: 'nowrap' }}>{r.pct}%</span></div> },
                            ]}
                            rows={SCHEDULE.map((r, i) => ({ ...r, id: i }))}
                        />
                    </Card>
                )}

                {tab === 'seeds' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 15, fontFamily: "var(--font-display)", marginBottom: 6 }}>External Warmup Seed Pool + Peer Inboxes</div>
                        <div style={{ color: 'var(--text2)', fontSize: 13, marginBottom: 16 }}>
                            Warmup automatically pairs your own connected inboxes ({inboxes.length} peer nodes) with these trusted external seed addresses.
                        </div>
                        <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                            <Input
                                placeholder="Add trusted seed email (e.g. seed@gmail.com)"
                                value={newSeed}
                                onChange={e => setNewSeed(e.target.value)}
                                wrapStyle={{ flex: 1, marginBottom: 0 }}
                            />
                            <Btn onClick={() => {
                                const em = newSeed.trim().toLowerCase();
                                if (!em || !em.includes('@')) { showToast('Enter a valid email', 'error'); return; }
                                if (seeds.includes(em)) { showToast('Seed already in pool', 'error'); return; }
                                saveSeeds([...seeds, em]);
                                setNewSeed('');
                            }}>Add Seed</Btn>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            {seeds.map(s => (
                                <Chip key={s} label={s} onRemove={() => saveSeeds(seeds.filter(x => x !== s))} />
                            ))}
                        </div>
                    </Card>
                )}

                {tab === 'network' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                        <Card>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>Warmup Network Behavior</div>
                            {[
                                { label: 'Minimum pool size', val: '20 inboxes', ok: inboxes.length >= 20 },
                                { label: 'Reply rate target', val: '>80% of warmup emails', ok: true },
                                { label: 'Spam rescue', val: '20% rescued from spam folder', ok: true },
                                { label: 'Content randomization', val: 'Human-like, non-identical content', ok: true },
                                { label: 'Network type', val: 'Internal only (no shared pool risk)', ok: true },
                            ].map((item, i) => (
                                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                                    <div>
                                        <div style={{ color: 'var(--text1)', fontSize: 13 }}>{item.label}</div>
                                        <div style={{ color: 'var(--text2)', fontSize: 12 }}>{item.val}</div>
                                    </div>
                                    <span style={{ color: item.ok ? 'var(--green)' : 'var(--red)', fontSize: 16 }}>{item.ok ? '✓' : '✗'}</span>
                                </div>
                            ))}
                        </Card>
                        <Card>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>Conflict Detection</div>
                            <InfoBox type="warn">Warmup is automatically paused when a real campaign is hitting the same inbox at high volume to prevent reputation damage.</InfoBox>
                            {inboxes.map(i => (
                                <div key={i.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <div style={{ color: 'var(--text1)', fontSize: 12 }}>{i.display_name}</div>
                                        <div style={{ color: 'var(--text2)', fontSize: 11, fontFamily: "var(--font-mono)" }}>{i.email}</div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ color: i.sent_today > i.daily_limit * 0.8 ? 'var(--yellow)' : 'var(--green)', fontSize: 12, fontWeight: 600 }}>
                                            {i.sent_today > i.daily_limit * 0.8 ? 'High volume' : 'Normal'}
                                        </div>
                                        <div style={{ color: 'var(--text3)', fontSize: 11 }}>{i.sent_today}/{i.daily_limit} today</div>
                                    </div>
                                </div>
                            ))}
                        </Card>
                    </div>
                )}
            </div>
        </Section>
    );
};
