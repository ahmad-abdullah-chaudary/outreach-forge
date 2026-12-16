import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Leads = ({ state, setState, showToast, apiCall, searchTerm, confirm }) => {
    const { leads, campaigns } = state;
    const [filter, setFilter] = useState('all');
    const [search, setSearch] = useState('');
    const [modal, setModal] = useState(null);
    const [csvText, setCsvText] = useState('');
    const [addForm, setAddForm] = useState({ first_name: '', last_name: '', email: '', company: '', website: '', city: '', industry: '', campaignId: '', custom_fields: {} });
    useEffect(() => {
        if (modal?.type === 'edit') {
            setAddForm({ ...modal.lead });
        } else if (modal?.type === 'add') {
            setAddForm({ first_name: '', last_name: '', email: '', company: '', website: '', city: '', industry: '', campaignId: '', custom_fields: {} });
        }
    }, [modal]);

    const filtered = leads.filter(l => {
        if (filter !== 'all' && l.status !== filter) return false;
        const q = (searchTerm || search).toLowerCase();
        if (q && !`${l.email} ${l.company} ${l.first_name} ${l.last_name}`.toLowerCase().includes(q)) return false;
        return true;
    });

    const addLead = async () => {
        if (!addForm.email || !addForm.first_name) { showToast('Email and first name required', 'error'); return; }
        try {
            const payload = { ...addForm };
            if (!payload.campaignId) delete payload.campaignId; // Optional link

            await apiCall('/leads', 'POST', {
                ...payload,
                status: 'pending',
                bounce_type: null, sequence_step: 0, suppressed: false, last_contacted: null
            });
            showToast('Lead added');
            setModal(null);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const importCSV = async () => {
        const lines = csvText.trim().split('\n').filter(Boolean);
        const payload = [];
        lines.forEach(line => {
            const [first_name = '', last_name = '', email = '', company = '', website = '', city = '', industry = ''] = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
            if (email && email.includes('@')) {
                payload.push({ first_name, last_name, email, company, website, city, industry, status: 'pending', sequence_step: 0, suppressed: false, campaignId: addForm.campaignId || undefined });
            }
        });
        if (payload.length === 0) return;
        try {
            const res = await apiCall('/leads/import', 'POST', payload);
            showToast(`Imported ${res.count} leads`);
            setModal(null);
            setCsvText('');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const suppress = async (id, reason) => {
        try {
            await apiCall(`/leads/${id}`, 'PATCH', {
                suppressed: true,
                suppression_reason: reason,
                status: reason === 'unsubscribe' ? 'unsubscribed' : reason === 'bounce' ? 'bounced' : 'opted_out'
            });
            showToast(`Lead suppressed (${reason})`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const gdprDelete = async (id) => {
        const ok = await confirm({ title: 'GDPR Erasure', message: 'This will permanently delete all data for this lead from the entire infrastructure. This action is irreversible and required for compliance.', confirmLabel: 'Erase Data' });
        if (!ok) return;
        try {
            await apiCall(`/leads/${id}`, 'DELETE');
            showToast('Lead permanently deleted');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const [selectedIds, setSelectedIds] = useState([]);
    const [pageNum, setPageNum] = useState(1);
    const PAGE_SIZE = 50;
    const [verifyingLeads, setVerifyingLeads] = useState(false);
    const [enrichingLeads, setEnrichingLeads] = useState(false);

    const enrichLeads = async () => {
        setEnrichingLeads(true);
        try {
            const res = await apiCall('/leads/enrich', 'POST', {
                leadIds: selectedIds.length > 0 ? selectedIds : undefined
            });
            showToast(`AI Enriched ${res.enriched}/${res.total} lead(s) with {{ai_icebreaker}} & {{pain_point}}`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
        setEnrichingLeads(false);
    };
    const [aiIcebreaking, setAiIcebreaking] = useState(false);

    const generateIcebreakers = async () => {
        setAiIcebreaking(true);
        try {
            const res = await apiCall('/ai/icebreaker', 'POST', {
                leadIds: selectedIds.length > 0 ? selectedIds : undefined
            });
            showToast(`Generated AI {{icebreaker}} for ${res.updated} lead(s)`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
        setAiIcebreaking(false);
    };
    const [csvHeaders, setCsvHeaders] = useState([]);
    const [csvMapping, setCsvMapping] = useState({});
    const [importCampaignId, setImportCampaignId] = useState('');

    const STANDARD_FIELDS = ['first_name', 'last_name', 'email', 'company', 'website', 'city', 'industry'];

    const handleCsvChange = (txt) => {
        setCsvText(txt);
        const firstLine = txt.trim().split('\n')[0] || '';
        if (!firstLine) { setCsvHeaders([]); setCsvMapping({}); return; }
        const cols = firstLine.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
        setCsvHeaders(cols);
        const auto = {};
        cols.forEach((c, idx) => {
            const norm = c.toLowerCase().replace(/\s+/g, '_');
            if (STANDARD_FIELDS.includes(norm)) auto[idx] = norm;
            else if (norm.includes('email')) auto[idx] = 'email';
            else if (norm.includes('first')) auto[idx] = 'first_name';
            else if (norm.includes('last')) auto[idx] = 'last_name';
            else if (norm.includes('company') || norm.includes('org')) auto[idx] = 'company';
            else auto[idx] = `custom:${norm || `col_${idx}`}`;
        });
        setCsvMapping(auto);
    };

    const importMappedCSV = async () => {
        const lines = csvText.trim().split('\n').filter(Boolean);
        if (lines.length < 2) { showToast('Include a header row and at least 1 lead row', 'error'); return; }
        const payload = [];
        lines.slice(1).forEach(line => {
            const vals = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
            const row = { status: 'pending', sequence_step: 0, suppressed: false, custom_fields: {}, campaignId: importCampaignId || undefined };
            vals.forEach((v, idx) => {
                const target = csvMapping[idx];
                if (!target || target === 'skip') return;
                if (target.startsWith('custom:')) {
                    row.custom_fields[target.slice(7)] = v;
                } else {
                    row[target] = v;
                }
            });
            if (row.email && row.email.includes('@')) {
                if (!row.first_name) row.first_name = row.email.split('@')[0];
                payload.push(row);
            }
        });
        if (payload.length === 0) { showToast('No valid email rows found', 'error'); return; }
        try {
            const res = await apiCall('/leads/import', 'POST', payload);
            showToast(`Imported ${res.count} leads with custom field mapping`);
            setModal(null);
            setCsvText('');
            setCsvHeaders([]);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const verifyLeads = async (deep = false) => {
        setVerifyingLeads(true);
        try {
            const res = await apiCall('/leads/verify', 'POST', {
                leadIds: selectedIds.length > 0 ? selectedIds : undefined,
                suppressInvalid: true,
                deep
            });
            showToast(`Verified ${res.total} leads: ${res.valid} valid, ${res.risky} risky, ${res.invalid} invalid (suppressed)`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
        setVerifyingLeads(false);
    };

    const toggleSelect = id => setSelectedIds(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
    const toggleAll = () => setSelectedIds(selectedIds.length === filtered.length && filtered.length > 0 ? [] : filtered.map(l => l.id));

    const batchDelete = async () => {
        const ok = await confirm({ title: 'Batch Delete Leads', message: `You are about to permanently delete ${selectedIds.length} leads. They will be removed from all active and paused campaigns.` });
        if (!ok) return;
        try {
            await apiCall('/leads/batch-delete', 'POST', { ids: selectedIds });
            showToast('Batch delete completed');
            setSelectedIds([]);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const suppressedCount = leads.filter(l => l.suppressed).length;
    const repliedCount = leads.filter(l => l.status === 'replied').length;

    const paginated = filtered.slice((pageNum - 1) * PAGE_SIZE, pageNum * PAGE_SIZE);
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

    return (
        <Section title="Leads" sub="Manage prospects, verify email MX records, and inspect custom variables"
            action={
                <div style={{ display: 'flex', gap: 8 }}>
                    {selectedIds.length > 0 && <Btn variant="danger" onClick={batchDelete}>Delete Selected ({selectedIds.length})</Btn>}
                    <Btn variant="secondary" loading={verifyingLeads} onClick={() => verifyLeads(false)}>Verify Emails (MX)</Btn>
                    <Btn variant="secondary" loading={verifyingLeads} onClick={() => verifyLeads(true)}>Deep Verify (SMTP)</Btn>
                    <Btn variant="secondary" loading={enrichingLeads} onClick={enrichLeads}>AI Enrich Websites</Btn>
                    <Btn variant="secondary" loading={aiIcebreaking} onClick={generateIcebreakers}>AI Icebreakers</Btn>
                    <Btn variant="secondary" onClick={() => setModal({ type: 'import' })}>Import CSV</Btn>
                    <Btn onClick={() => setModal({ type: 'add' })}>+ Add Lead</Btn>
                </div>
            }>
            <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search email, company, name..." style={{ flex: 1, minWidth: 200, background: 'var(--bg2)', border: '1px solid var(--border2)', borderRadius: 8, padding: '8px 13px', color: 'var(--text0)', fontSize: 13, outline: 'none' }} />
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {['all', 'pending', 'sent', 'replied', 'bounced', 'unsubscribed', 'opted_out', 'interested'].map(s => (
                        <button key={s} onClick={() => setFilter(s)} style={{ padding: '7px 14px', borderRadius: 7, border: `1px solid ${filter === s ? 'var(--accent)' : 'var(--border)'}`, background: filter === s ? '#00d9ff0a' : 'transparent', color: filter === s ? 'var(--accent)' : 'var(--text2)', fontSize: 11, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize' }}>{s} ({s === 'all' ? leads.length : s === 'interested' ? leads.filter(l => l.category === 'interested').length : leads.filter(l => l.status === s).length})</button>
                    ))}
                </div>
            </div>

            <Card style={{ padding: 0, overflow: 'hidden' }}>
                <Table
                    cols={[
                        { key: 'select', label: <input type="checkbox" checked={selectedIds.length === filtered.length && filtered.length > 0} onChange={toggleAll} />, render: r => <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => toggleSelect(r.id)} />, width: 40 },
                        { key: 'name', label: 'Name', render: r => <span style={{ color: 'var(--text1)', fontWeight: 600 }}>{r.first_name} {r.last_name}</span> },
                        { key: 'email', label: 'Email', render: r => <span style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>{r.email}</span> },
                        { key: 'company', label: 'Company', render: r => <span>{r.company || '—'}</span> },
                        { key: 'industry', label: 'Industry', render: r => <span style={{ fontSize: 12 }}>{r.industry || '—'}</span> },
                        { key: 'status', label: 'Status', render: r => <Badge status={r.status} /> },
                        { key: 'sentiment', label: 'Sentiments', render: r => r.category ? <Badge status={r.category} /> : <span style={{ color: 'var(--text3)' }}>—</span> },
                        { key: 'step', label: 'Step', render: r => <span style={{ fontFamily: "var(--font-mono)" }}>{r.sequence_step}</span> },
                        { key: 'suppressed', label: 'Suppressed', render: r => r.suppressed ? <Badge status="error" label={r.suppression_reason || 'yes'} /> : <span style={{ color: 'var(--text3)' }}>—</span> },
                        { key: 'last_contacted', label: 'Last Contact', render: r => <span style={{ fontSize: 12 }}>{r.last_contacted || '—'}</span> },
                        {
                            key: 'actions', label: 'Actions', render: r => (
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <Btn size="sm" variant="secondary" onClick={() => setModal({ type: 'inspect', lead: r })}>Inspect</Btn>
                                    <Btn size="sm" variant="secondary" onClick={() => setModal({ type: 'edit', lead: r })}>Edit</Btn>
                                    {!r.suppressed && <Btn size="sm" variant="warning" onClick={() => suppress(r.id, 'manual')}>Suppress</Btn>}
                                    <Btn size="sm" variant="danger" onClick={() => gdprDelete(r.id)}>Delete</Btn>
                                </div>
                            )
                        },
                    ]}
                    rows={paginated}
                    empty="No leads match current filter"
                />
                {totalPages > 1 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: '1px solid var(--border)', background: 'var(--bg0)', fontSize: 12.5, color: 'var(--text2)' }}>
                        <span>Showing {(pageNum - 1) * PAGE_SIZE + 1}–{Math.min(pageNum * PAGE_SIZE, filtered.length)} of {filtered.length}</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                            <Btn size="sm" variant="secondary" disabled={pageNum <= 1} onClick={() => setPageNum(p => p - 1)}>Prev</Btn>
                            <Btn size="sm" variant="secondary" disabled={pageNum >= totalPages} onClick={() => setPageNum(p => p + 1)}>Next</Btn>
                        </div>
                    </div>
                )}
            </Card>

            {(modal?.type === 'add' || modal?.type === 'edit') && (
                <Modal
                    title={modal.type === 'add' ? "Add Lead" : "Edit Lead"}
                    subtitle={modal.type === 'add' ? "Lead will be checked against the global suppression list" : "Update prospect parameters"}
                    onClose={() => setModal(null)}
                >
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <Input label="First Name *" value={addForm.first_name} onChange={e => setAddForm(f => ({ ...f, first_name: e.target.value }))} />
                        <Input label="Last Name" value={addForm.last_name} onChange={e => setAddForm(f => ({ ...f, last_name: e.target.value }))} />
                    </div>
                    <Input label="Email Address *" type="email" value={addForm.email} onChange={e => setAddForm(f => ({ ...f, email: e.target.value }))} />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <Input label="Company" value={addForm.company} onChange={e => setAddForm(f => ({ ...f, company: e.target.value }))} />
                        <Input label="Website" value={addForm.website} onChange={e => setAddForm(f => ({ ...f, website: e.target.value }))} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <Input label="City" value={addForm.city} onChange={e => setAddForm(f => ({ ...f, city: e.target.value }))} />
                        <Input label="Industry" value={addForm.industry} onChange={e => setAddForm(f => ({ ...f, industry: e.target.value }))} />
                    </div>
                    <Select label="Assign to Campaign" value={addForm.campaignId} onChange={e => setAddForm(f => ({ ...f, campaignId: e.target.value }))} options={[{ value: '', label: '— Unassigned —' }, ...campaigns.map(c => ({ value: c.id, label: c.name }))]} />

                    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12 }}>
                        <Btn variant="ghost" onClick={() => setModal(null)}>Cancel</Btn>
                        <Btn onClick={modal.type === 'add' ? addLead : async () => {
                            try {
                                await apiCall(`/leads/${modal.lead.id}`, 'PATCH', addForm);
                                showToast('Lead updated successfully');
                                setModal(null);
                                window.dispatchEvent(new CustomEvent('of-refresh-state'));
                            } catch (e) { }
                        }}>
                            {modal.type === 'add' ? 'Add Lead' : 'Save Changes'}
                        </Btn>
                    </div>
                </Modal>
            )}

            {modal?.type === 'import' && (
                <Modal title="Bulk Import Leads (CSV + Custom Fields)" subtitle="Paste CSV with header row or upload a .csv file. Map columns to standard or {{custom}} variables." onClose={() => setModal(null)} width={720}>
                    <InfoBox type="warn"><strong>Compliance:</strong> By importing, you confirm you have a lawful basis to contact these individuals.</InfoBox>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <Select label="Assign to Campaign" value={importCampaignId} onChange={e => setImportCampaignId(e.target.value)} options={[{ value: '', label: '— Unassigned —' }, ...campaigns.map(c => ({ value: c.id, label: c.name }))]} />
                        <label style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--accent)', cursor: 'pointer', padding: '8px 14px', border: '1px solid var(--border2)', borderRadius: 9, background: '#fff', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {Icons.upload(14)} Upload .csv File
                            <input type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = ev => handleCsvChange(String(ev.target?.result || ''));
                                reader.readAsText(file);
                            }} />
                        </label>
                    </div>
                    <Textarea label="CSV Data (with header row)" value={csvText} onChange={e => handleCsvChange(e.target.value)} placeholder={"first_name,last_name,email,company,icebreaker\nSarah,Mitchell,sarah@techventures.io,TechVentures,Loved your Series A announcement!"} style={{ height: 150, fontFamily: "var(--font-mono)", fontSize: 12 }} />
                    {csvHeaders.length > 0 && (
                        <div style={{ marginBottom: 16, padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg0)' }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text0)', marginBottom: 10 }}>Column Mapping ({csvHeaders.length} columns detected)</div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10 }}>
                                {csvHeaders.map((h, idx) => (
                                    <div key={idx} style={{ background: '#fff', padding: 8, borderRadius: 8, border: '1px solid var(--border)' }}>
                                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text2)', marginBottom: 4 }}>{h}</div>
                                        <select
                                            value={csvMapping[idx] || 'skip'}
                                            onChange={e => setCsvMapping(m => ({ ...m, [idx]: e.target.value }))}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid var(--border2)', fontSize: 12 }}
                                        >
                                            {STANDARD_FIELDS.map(f => <option key={f} value={f}>{f}</option>)}
                                            <option value={`custom:${h.toLowerCase().replace(/\s+/g, '_')}`}>Custom: {`{{${h.toLowerCase().replace(/\s+/g, '_')}}}`}</option>
                                            <option value="skip">— Skip —</option>
                                        </select>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                        <Btn variant="ghost" onClick={() => setModal(null)}>Cancel</Btn>
                        <Btn onClick={importMappedCSV} disabled={!csvText.trim()}>Import Mapped Leads</Btn>
                    </div>
                </Modal>
            )}

            {modal?.type === 'inspect' && modal.lead && (
                <Modal title={`${modal.lead.first_name} ${modal.lead.last_name || ''}`} subtitle={modal.lead.email} onClose={() => setModal(null)} width={640}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
                        <Card style={{ padding: 14 }}>
                            <div style={{ fontSize: 11, color: 'var(--text2)', fontWeight: 600 }}>Status & Step</div>
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                                <Badge status={modal.lead.status} />
                                <span style={{ fontSize: 12.5, fontFamily: 'var(--font-mono)' }}>Step {modal.lead.sequence_step || 0}</span>
                            </div>
                        </Card>
                        <Card style={{ padding: 14 }}>
                            <div style={{ fontSize: 11, color: 'var(--text2)', fontWeight: 600 }}>Company & Location</div>
                            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text0)', marginTop: 6 }}>
                                {modal.lead.company || '—'} {modal.lead.city ? `· ${modal.lead.city}` : ''}
                            </div>
                        </Card>
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text0)', marginBottom: 8 }}>Custom Variables & Verification</div>
                    <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg0)', marginBottom: 18 }}>
                        {modal.lead.custom_fields && Object.keys(modal.lead.custom_fields).length > 0 ? (
                            Object.entries(modal.lead.custom_fields).map(([k, v]) => (
                                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 12.5 }}>
                                    <code style={{ color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>{`{{${k}}}`}</code>
                                    <span style={{ color: 'var(--text1)' }}>{String(v)}</span>
                                </div>
                            ))
                        ) : (
                            <div style={{ color: 'var(--text2)', fontSize: 12.5 }}>No custom variables stored for this lead.</div>
                        )}
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text0)', marginBottom: 8 }}>Activity Timeline</div>
                    <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                        {(state.auditLog || []).filter(l => l.lead === modal.lead.email).length === 0 ? (
                            <div style={{ color: 'var(--text2)', fontSize: 12.5 }}>No recorded events yet.</div>
                        ) : (
                            (state.auditLog || []).filter(l => l.lead === modal.lead.email).map(l => (
                                <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                                    <span style={{ fontWeight: 600, color: 'var(--text0)' }}>{l.event}</span>
                                    <span style={{ color: 'var(--text2)' }}>{l.result} · {new Date(l.ts).toLocaleString()}</span>
                                </div>
                            ))
                        )}
                    </div>
                </Modal>
            )}
        </Section>
    );
};
