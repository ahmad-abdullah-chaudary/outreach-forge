import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Campaigns = ({ state, setState, showToast, apiCall, searchTerm, confirm }) => {
    const [showCreate, setShowCreate] = useState(false);
    const [editingCampaign, setEditingCampaign] = useState(null);
    const [loading, setLoading] = useState(false);
    const [form, setForm] = useState({
        name: '', sequence_id: '', list_id: 'list_1', selectedInboxes: [],
        daily_limit: 100, send_window_start: '08:00', send_window_end: '18:00',
        send_days: ['mon', 'tue', 'wed', 'thu', 'fri'],
        domain_hourly_cap: 50,
        plain_text_only: false, stop_on_company_reply: true,
        track_opens: true, track_clicks: true,
        is_subsequence: false, parent_campaign_id: '', trigger_status: 'interested'
    });

    const toggleInbox = (inboxId) => {
        setForm(prev => ({
            ...prev,
            selectedInboxes: prev.selectedInboxes.includes(inboxId)
                ? prev.selectedInboxes.filter(id => id !== inboxId)
                : [...prev.selectedInboxes, inboxId]
        }));
    };

    const createCampaign = async () => {
        if (!form.name || !form.sequence_id) { showToast('Name and sequence required', 'error'); return; }
        if (form.selectedInboxes.length === 0) { showToast('Select at least one inbox', 'error'); return; }
        setLoading(true);
        try {
            await apiCall('/campaigns', 'POST', {
                name: form.name,
                sequenceId: form.sequence_id,
                lead_source_id: form.list_id,
                status: 'draft',
                sent: 0, replied: 0, bounced: 0,
                daily_limit: Number(form.daily_limit) || 100,
                send_window_start: form.send_window_start || '08:00',
                send_window_end: form.send_window_end || '18:00',
                send_days: form.send_days,
                domain_hourly_cap: Number(form.domain_hourly_cap) || 50,
                plain_text_only: !!form.plain_text_only,
                stop_on_company_reply: form.stop_on_company_reply !== false,
                track_opens: form.track_opens,
                track_clicks: form.track_clicks,
                is_subsequence: form.is_subsequence,
                parent_campaign_id: form.is_subsequence ? (form.parent_campaign_id || null) : null,
                trigger_status: form.is_subsequence ? form.trigger_status : null,
                inbox_pool: form.selectedInboxes,
                domain_pool: state.domains.map(d => d.id)
            });
            showToast('Campaign created');
            setShowCreate(false);
            setForm({
                name: '', sequence_id: '', list_id: 'list_1', selectedInboxes: [],
                daily_limit: 100, send_window_start: '08:00', send_window_end: '18:00',
                track_opens: true, track_clicks: true,
                is_subsequence: false, parent_campaign_id: '', trigger_status: 'interested'
            });
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
        setLoading(false);
    };

    const startCampaign = async (id) => {
        try {
            await apiCall(`/campaigns/${id}/start`, 'POST');
            showToast('Campaign started successfully');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const pauseCampaign = async (id) => {
        try {
            await apiCall(`/campaigns/${id}/pause`, 'POST');
            showToast('Campaign paused');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const resumeCampaign = async (id) => {
        try {
            await apiCall(`/campaigns/${id}/resume`, 'POST');
            showToast('Campaign resumed');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const deleteCampaign = async (id) => {
        const ok = await confirm({ title: 'Delete Campaign', message: 'Are you sure? This will permanently delete all campaign data, stats, and configurations. Ongoing dispatch will be halted immediately.' });
        if (!ok) return;
        try {
            await apiCall(`/campaigns/${id}`, 'DELETE');
            showToast('Campaign deleted');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const updateCampaign = async () => {
        if (!editingCampaign.name) { showToast('Name is required', 'error'); return; }
        if (!editingCampaign.selectedInboxes || editingCampaign.selectedInboxes.length === 0) { showToast('Select at least one inbox', 'error'); return; }
        setLoading(true);
        try {
            await apiCall(`/campaigns/${editingCampaign.id}`, 'PATCH', {
                name: editingCampaign.name,
                sequenceId: editingCampaign.sequenceId,
                inbox_pool: editingCampaign.selectedInboxes,
                daily_limit: Number(editingCampaign.daily_limit) || 100,
                send_window_start: editingCampaign.send_window_start || '08:00',
                send_window_end: editingCampaign.send_window_end || '18:00',
                send_days: editingCampaign.send_days || ['mon', 'tue', 'wed', 'thu', 'fri'],
                domain_hourly_cap: Number(editingCampaign.domain_hourly_cap) || 50,
                plain_text_only: !!editingCampaign.plain_text_only,
                stop_on_company_reply: editingCampaign.stop_on_company_reply !== false,
                track_opens: editingCampaign.track_opens !== false,
                track_clicks: editingCampaign.track_clicks !== false,
                is_subsequence: !!editingCampaign.is_subsequence,
                parent_campaign_id: editingCampaign.is_subsequence ? (editingCampaign.parent_campaign_id || null) : null,
                trigger_status: editingCampaign.is_subsequence ? (editingCampaign.trigger_status || 'interested') : null
            });
            showToast('Campaign settings updated');
            setEditingCampaign(null);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
        setLoading(false);
    };

    const toggleEditInbox = (inboxId) => {
        setEditingCampaign(prev => ({
            ...prev,
            selectedInboxes: prev.selectedInboxes?.includes(inboxId)
                ? prev.selectedInboxes.filter(id => id !== inboxId)
                : [...(prev.selectedInboxes || []), inboxId]
        }));
    };

    return (
        <Section title="Campaigns" sub="Manage multi-step outreach campaigns and sending schedules" action={<Btn onClick={() => setShowCreate(true)}>+ New Campaign</Btn>}>
            <Card style={{ padding: 0, overflow: 'hidden' }}>
                <Table
                    cols={[
                        {
                            label: 'Campaign', key: 'name', render: row => (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <span style={{ color: 'var(--text0)', fontWeight: 600 }}>{row.name}</span>
                                            {row.is_subsequence && <Chip color="var(--purple)">Subsequence ({row.trigger_status || 'auto'})</Chip>}
                                        </div>
                                        <div style={{ color: 'var(--text2)', fontSize: 11.5, marginTop: 2 }}>
                                            Window: {row.send_window_start || '08:00'}–{row.send_window_end || '18:00'} · Limit: {row.daily_limit || 100}/day
                                        </div>
                                    </div>
                                </div>
                            )
                        },
                        { label: 'Status', key: 'status', render: row => <Badge status={row.status} /> },
                        {
                            label: 'Progress', render: row => (
                                <div style={{ width: 140 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 6 }}>
                                        <span style={{ color: 'var(--text2)', fontWeight: 700 }}>{fmtNum(row.sent)} / {fmtNum(row.leads)}</span>
                                        <span style={{ color: 'var(--text1)' }}>{Math.round((row.sent || 0) / (row.leads || 1) * 100)}%</span>
                                    </div>
                                    <ProgressBar value={row.sent} max={row.leads} color="var(--accent2)" height={4} />
                                </div>
                            )
                        },
                        {
                            label: 'Performance', render: row => (
                                <div style={{ display: 'flex', gap: 14 }}>
                                    <div>
                                        <div style={{ color: 'var(--accent)', fontWeight: 700, fontSize: 13 }}>{fmtPct(row.sent > 0 ? (row.opens || 0) / row.sent : 0)}</div>
                                        <div style={{ color: 'var(--text3)', fontSize: 10, textTransform: 'uppercase' }}>Open</div>
                                    </div>
                                    <div>
                                        <div style={{ color: 'var(--purple)', fontWeight: 700, fontSize: 13 }}>{fmtPct(row.sent > 0 ? (row.clicks || 0) / row.sent : 0)}</div>
                                        <div style={{ color: 'var(--text3)', fontSize: 10, textTransform: 'uppercase' }}>Click</div>
                                    </div>
                                    <div>
                                        <div style={{ color: 'var(--green)', fontWeight: 700, fontSize: 13 }}>{fmtPct(row.sent > 0 ? row.replied / row.sent : 0)}</div>
                                        <div style={{ color: 'var(--text3)', fontSize: 10, textTransform: 'uppercase' }}>Reply</div>
                                    </div>
                                    <div>
                                        <div style={{ color: 'var(--red)', fontWeight: 700, fontSize: 13 }}>{fmtPct(row.sent > 0 ? row.bounced / row.sent : 0)}</div>
                                        <div style={{ color: 'var(--text3)', fontSize: 10, textTransform: 'uppercase' }}>Bounce</div>
                                    </div>
                                </div>
                            )
                        },
                        {
                            label: 'Actions', render: row => (
                                <div style={{ display: 'flex', gap: 8 }}>
                                    {row.status === 'active' && <Btn size="sm" variant="warning" onClick={() => pauseCampaign(row.id)}>Pause</Btn>}
                                    {row.status === 'paused' && <Btn size="sm" variant="success" onClick={() => resumeCampaign(row.id)}>Resume</Btn>}
                                    {(row.status === 'draft' || row.status === 'completed') && <Btn size="sm" variant="success" onClick={() => startCampaign(row.id)}>Start</Btn>}
                                    <Btn size="sm" variant="secondary" onClick={() => setEditingCampaign({ ...row, sequence_id: row.sequenceId, selectedInboxes: row.inbox_pool || [] })}>Edit</Btn>
                                    <Btn size="sm" variant="danger" onClick={() => deleteCampaign(row.id)}>Delete</Btn>
                                </div>
                            )
                        }
                    ]}
                    rows={state.campaigns.filter(c => !searchTerm || c.name.toLowerCase().includes(searchTerm.toLowerCase()))}
                    empty="Construct your first campaign to begin outreach."
                />
            </Card>

            {showCreate && (
                <Modal title="Initialize New Campaign" subtitle="Configure protocol parameters and lead source" onClose={() => setShowCreate(false)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        <Input label="Campaign Identifier" placeholder="e.g. Q1 Growth Protocol" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                            <Select label="Lead Source" value={form.list_id} onChange={e => setForm({ ...form, list_id: e.target.value })} options={[
                                { value: '', label: state.leads.length === 0 ? 'No leads imported yet' : 'All Leads (Global Pool)' },
                                ...(() => {
                                    const campaigns = {};
                                    state.leads.forEach(l => { if (l.campaignId) campaigns[l.campaignId] = (campaigns[l.campaignId] || 0) + 1; });
                                    return state.campaigns.map(c => ({ value: c.id, label: `${c.name} (${campaigns[c.id] || 0} leads)` }));
                                })()
                            ]} />
                            <Select label="Sequence Template" value={form.sequence_id} onChange={e => setForm({ ...form, sequence_id: e.target.value })} options={[{ value: '', label: 'Select sequence...' }, ...state.sequences.map(s => ({ value: s.id, label: s.name }))]} />
                        </div>
                        <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginBottom: 8 }}>Select Sending Inboxes</div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8, maxHeight: 150, overflowY: 'auto', padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>
                                {state.inboxes.filter(i => i.status === 'active').map(inbox => (
                                    <label key={inbox.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', background: form.selectedInboxes.includes(inbox.id) ? 'rgba(99,102,241,0.15)' : 'transparent', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>
                                        <input type="checkbox" checked={form.selectedInboxes.includes(inbox.id)} onChange={() => toggleInbox(inbox.id)} />
                                        <span style={{ color: 'var(--text1)' }}>{inbox.email}</span>
                                        <span style={{ color: 'var(--text3)', fontSize: 10, marginLeft: 'auto' }}>{inbox.daily_limit}/day</span>
                                    </label>
                                ))}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>Selected: {form.selectedInboxes.length} inbox(es) · Daily capacity: {state.inboxes.filter(i => form.selectedInboxes.includes(i.id)).reduce((sum, i) => sum + (i.daily_limit || 35), 0)} emails</div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
                            <Input label="Daily Limit" type="number" value={form.daily_limit} onChange={e => setForm({ ...form, daily_limit: e.target.value })} />
                            <Input label="Domain Hourly Cap" type="number" value={form.domain_hourly_cap} onChange={e => setForm({ ...form, domain_hourly_cap: e.target.value })} />
                            <Input label="Window Start" value={form.send_window_start} onChange={e => setForm({ ...form, send_window_start: e.target.value })} placeholder="08:00" />
                            <Input label="Window End" value={form.send_window_end} onChange={e => setForm({ ...form, send_window_end: e.target.value })} placeholder="18:00" />
                        </div>
                        <div>
                            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>Active Sending Days</div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => {
                                    const active = (form.send_days || []).includes(day);
                                    return (
                                        <button key={day} type="button" onClick={() => setForm(f => ({ ...f, send_days: active ? f.send_days.filter(d => d !== day) : [...(f.send_days || []), day] }))}
                                            style={{ padding: '5px 10px', borderRadius: 6, border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`, background: active ? 'var(--accent-soft)' : 'transparent', color: active ? 'var(--accent)' : 'var(--text2)', fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', cursor: 'pointer' }}>
                                            {day}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', padding: '10px 12px', background: 'var(--bg0)', borderRadius: 8, border: '1px solid var(--border)' }}>
                            <Toggle checked={form.track_opens} onChange={v => setForm({ ...form, track_opens: v })} label="Track Opens" />
                            <Toggle checked={form.track_clicks} onChange={v => setForm({ ...form, track_clicks: v })} label="Track Link Clicks" />
                            <Toggle checked={form.plain_text_only} onChange={v => setForm({ ...form, plain_text_only: v })} label="Plain-Text Only" />
                            <Toggle checked={form.stop_on_company_reply} onChange={v => setForm({ ...form, stop_on_company_reply: v })} label="Stop on Company Reply" />
                            <Toggle checked={form.is_subsequence} onChange={v => setForm({ ...form, is_subsequence: v })} label="Subsequence" />
                        </div>
                        {form.is_subsequence && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                <Select label="Parent Campaign" value={form.parent_campaign_id} onChange={e => setForm({ ...form, parent_campaign_id: e.target.value })} options={[{ value: '', label: 'Any Campaign' }, ...state.campaigns.filter(c => !c.is_subsequence).map(c => ({ value: c.id, label: c.name }))]} />
                                <Select label="Trigger On Status" value={form.trigger_status} onChange={e => setForm({ ...form, trigger_status: e.target.value })} options={[
                                    { value: 'interested', label: 'Interested Reply' },
                                    { value: 'out_of_office', label: 'Out of Office' },
                                    { value: 'neutral', label: 'Neutral Reply' }
                                ]} />
                            </div>
                        )}
                        <InfoBox type="success"><strong>Manual Dispatch Mode:</strong> Emails will be queued sequentially with a 15-second stagger as soon as you start the campaign.</InfoBox>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
                            <Btn variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Btn>
                            <Btn loading={loading} onClick={createCampaign}>Create Protocol</Btn>
                        </div>
                    </div>
                </Modal>
            )}

            {editingCampaign && (
                <Modal title="Edit Campaign Protocol" subtitle="Modify operational parameters for this workflow" onClose={() => setEditingCampaign(null)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        <Input label="Campaign Identifier" value={editingCampaign.name} onChange={e => setEditingCampaign({ ...editingCampaign, name: e.target.value })} />
                        <Select label="Execution Sequence" value={editingCampaign.sequenceId} onChange={e => setEditingCampaign({ ...editingCampaign, sequenceId: e.target.value })}
                            options={[{ value: '', label: 'Select sequence...' }, ...state.sequences.map(s => ({ value: s.id, label: s.name }))]} />
                        <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginBottom: 8 }}>Sending Inboxes</div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8, maxHeight: 120, overflowY: 'auto', padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>
                                {state.inboxes.filter(i => i.status === 'active').map(inbox => (
                                    <label key={inbox.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', background: editingCampaign.selectedInboxes?.includes(inbox.id) ? 'rgba(99,102,241,0.15)' : 'transparent', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}>
                                        <input type="checkbox" checked={editingCampaign.selectedInboxes?.includes(inbox.id) || false} onChange={() => toggleEditInbox(inbox.id)} />
                                        <span style={{ color: 'var(--text1)' }}>{inbox.email}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
                            <Input label="Daily Limit" type="number" value={editingCampaign.daily_limit ?? 100} onChange={e => setEditingCampaign({ ...editingCampaign, daily_limit: e.target.value })} />
                            <Input label="Domain Hourly Cap" type="number" value={editingCampaign.domain_hourly_cap ?? 50} onChange={e => setEditingCampaign({ ...editingCampaign, domain_hourly_cap: e.target.value })} />
                            <Input label="Window Start" value={editingCampaign.send_window_start || '08:00'} onChange={e => setEditingCampaign({ ...editingCampaign, send_window_start: e.target.value })} />
                            <Input label="Window End" value={editingCampaign.send_window_end || '18:00'} onChange={e => setEditingCampaign({ ...editingCampaign, send_window_end: e.target.value })} />
                        </div>
                        <div>
                            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>Active Sending Days</div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => {
                                    const days = editingCampaign.send_days || ['mon', 'tue', 'wed', 'thu', 'fri'];
                                    const active = days.includes(day);
                                    return (
                                        <button key={day} type="button" onClick={() => setEditingCampaign(ec => ({ ...ec, send_days: active ? days.filter(d => d !== day) : [...days, day] }))}
                                            style={{ padding: '5px 10px', borderRadius: 6, border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`, background: active ? 'var(--accent-soft)' : 'transparent', color: active ? 'var(--accent)' : 'var(--text2)', fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', cursor: 'pointer' }}>
                                            {day}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', padding: '10px 12px', background: 'var(--bg0)', borderRadius: 8, border: '1px solid var(--border)' }}>
                            <Toggle checked={editingCampaign.track_opens !== false} onChange={v => setEditingCampaign({ ...editingCampaign, track_opens: v })} label="Track Opens" />
                            <Toggle checked={editingCampaign.track_clicks !== false} onChange={v => setEditingCampaign({ ...editingCampaign, track_clicks: v })} label="Track Link Clicks" />
                            <Toggle checked={!!editingCampaign.plain_text_only} onChange={v => setEditingCampaign({ ...editingCampaign, plain_text_only: v })} label="Plain-Text Only" />
                            <Toggle checked={editingCampaign.stop_on_company_reply !== false} onChange={v => setEditingCampaign({ ...editingCampaign, stop_on_company_reply: v })} label="Stop on Company Reply" />
                            <Toggle checked={!!editingCampaign.is_subsequence} onChange={v => setEditingCampaign({ ...editingCampaign, is_subsequence: v })} label="Subsequence" />
                        </div>
                        {editingCampaign.is_subsequence && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                <Select label="Parent Campaign" value={editingCampaign.parent_campaign_id || ''} onChange={e => setEditingCampaign({ ...editingCampaign, parent_campaign_id: e.target.value })} options={[{ value: '', label: 'Any Campaign' }, ...state.campaigns.filter(c => !c.is_subsequence && c.id !== editingCampaign.id).map(c => ({ value: c.id, label: c.name }))]} />
                                <Select label="Trigger On Status" value={editingCampaign.trigger_status || 'interested'} onChange={e => setEditingCampaign({ ...editingCampaign, trigger_status: e.target.value })} options={[
                                    { value: 'interested', label: 'Interested Reply' },
                                    { value: 'out_of_office', label: 'Out of Office' },
                                    { value: 'neutral', label: 'Neutral Reply' }
                                ]} />
                            </div>
                        )}
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 10 }}>
                            <Btn variant="ghost" onClick={() => setEditingCampaign(null)}>Cancel</Btn>
                            <Btn onClick={updateCampaign} disabled={loading}>{loading ? 'Saving...' : 'Save Protocol'}</Btn>
                        </div>
                    </div>
                </Modal>
            )}
        </Section>
    );
};
