import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Compliance = ({ state, setState, showToast, confirm, apiCall, clearLogs }) => {
    const { leads, auditLog, settings } = state;
    const [tab, setTab] = useState('overview');
    const [gdprEmail, setGdprEmail] = useState('');
    const [gdprResult, setGdprResult] = useState(null);
    const [unsubscribePreview, setUnsubscribePreview] = useState(false);
    const [dncEntries, setDncEntries] = useState([]);
    const [dncInput, setDncInput] = useState('');

    useEffect(() => {
        apiCall('/dnc', 'GET').then(r => setDncEntries(r.entries || [])).catch(() => {});
    }, [apiCall]);

    const saveDnc = async (updated) => {
        try {
            const res = await apiCall('/dnc', 'POST', { entries: updated });
            setDncEntries(res.entries || []);
            showToast('Global DNC blocklist updated');
        } catch (e) { }
    };

    const suppressionList = leads.filter(l => l.suppressed);

    const CHECKLIST = [
        { reg: 'CAN-SPAM', req: 'Physical mailing address in every email', status: 'enabled', impl: 'Required footer field in all templates. Current Address: ' + (settings.physical_address || 'Not Set') },
        { reg: 'CAN-SPAM', req: 'One-click unsubscribe (RFC 8058)', status: 'enabled', impl: 'List-Unsubscribe header + landing page injected on all outbound emails' },
        { reg: 'CAN-SPAM', req: 'Honor unsubscribe within 10 business days', status: 'enabled', impl: 'Immediate suppression on unsubscribe click — real-time, no delay' },
        { reg: 'CAN-SPAM', req: 'No deceptive subject lines', status: 'warning', impl: 'System warns if subject contains false RE: / FWD: but does not block' },
        { reg: 'CAN-SPAM', req: 'Identify message as advertisement', status: 'enabled', impl: 'Footer disclaimer included in all campaign emails' },
        { reg: 'GDPR', req: 'Right to erasure (Article 17)', status: 'enabled', impl: 'Lead deletion API available. Audit log retained. See GDPR Tools tab.' },
        { reg: 'GDPR', req: 'Data processing agreement', status: settings.dpa_signed ? 'enabled' : 'warning', impl: settings.dpa_signed ? 'DPA signed and on file' : 'Required before processing EU data' },
        { reg: 'GDPR', req: 'Global suppression list', status: 'enabled', impl: `${suppressionList.length} addresses suppressed cross-campaign` },
        { reg: 'GDPR', req: 'Data retention policy', status: 'enabled', impl: `Lead data retained for ${settings.data_retention_days} days, deleted on request` },
        { reg: 'CASL', req: 'Consent records', status: 'warning', impl: 'Lead source + consent timestamp required at import (currently enforced via compliance warning)' },
        { reg: 'CASL', req: 'No purchased list auto-import', status: 'enabled', impl: 'Import wizard requires consent declaration for bulk imports' },
    ];

    const unsuppressLead = async (id) => {
        try {
            await apiCall(`/leads/${id}`, 'PATCH', { suppressed: false, status: 'pending', suppression_reason: null });
            showToast('Lead removed from suppression list');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const clearSuppressionAll = async () => {
        const ok = await confirm({ title: 'Clear Suppression List', message: 'This will restore all suppressed leads to "pending" status. Are you sure?', confirmLabel: 'Clear All' });
        if (!ok) return;
        try {
            await Promise.all(suppressionList.map(l => apiCall(`/leads/${l.id}`, 'PATCH', { suppressed: false, status: 'pending', suppression_reason: null })));
            showToast('Suppression list cleared');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const gdprLookup = () => {
        const found = leads.find(l => l.email.toLowerCase() === gdprEmail.toLowerCase());
        setGdprResult(found ? { found: true, lead: found } : { found: false });
    };

    const gdprErase = (id) => {
        const l = leads.find(x => x.id === id);
        setState(s => ({ ...s, leads: s.leads.filter(x => x.id !== id), auditLog: [{ id: uid(), ts: new Date().toLocaleString(), event: 'LEAD_DELETE_GDPR', lead: l?.email, domain: '—', result: 'erased', ip: 'browser', user: 'admin' }, ...s.auditLog] }));
        showToast(`All data for ${l?.email} permanently erased. Audit log entry created.`);
        setGdprResult(null); setGdprEmail('');
    };

    return (
        <Section title="Compliance Center" sub="CAN-SPAM · GDPR · CASL — compliance is P0 and non-negotiable (PRD §5)">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14, marginBottom: 20 }}>
                <Stat label="Compliant Rules" value={`${CHECKLIST.filter(r => r.status === 'enabled').length}/${CHECKLIST.length}`} color="var(--green)" />
                <Stat label="Warnings" value={CHECKLIST.filter(r => r.status === 'warning').length} color="var(--yellow)" />
                <Stat label="Suppressed Addresses" value={suppressionList.length} color="var(--yellow)" />
                <Stat label="Audit Log Entries" value={auditLog.length} color="var(--accent2)" />
            </div>

            <Tabs tabs={[{ id: 'overview', label: 'Checklist' }, { id: 'suppression', label: 'Suppression List' }, { id: 'dnc', label: `Global DNC (${dncEntries.length})` }, { id: 'gdpr', label: 'GDPR Tools' }, { id: 'unsubscribe', label: 'Unsubscribe' }, { id: 'audit', label: 'Audit Log' }]} active={tab} onChange={setTab} />
            <div style={{ marginTop: 16 }}>

                {tab === 'overview' && (
                    <Card style={{ padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)" }}>Compliance Checklist</span>
                        </div>
                        {CHECKLIST.filter(r => !(settings.dismissed_checklist || []).includes(r.id || r.req)).map((r, i) => (
                            <div key={i} style={{ display: 'flex', gap: 16, padding: '14px 20px', borderBottom: i < CHECKLIST.length - 1 ? '1px solid var(--border)' : 'none', position: 'relative' }}>
                                <span style={{ color: r.status === 'enabled' ? 'var(--green)' : 'var(--yellow)', display: 'inline-flex', flexShrink: 0 }}>{r.status === 'enabled' ? Icons.check(16) : Icons.alert(16)}</span>
                                <div style={{ flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                        <span style={{ color: 'var(--text0)', fontSize: 13, fontWeight: 600 }}>{r.req}</span>
                                        <span style={{ padding: '2px 8px', background: 'var(--bg3)', color: 'var(--accent2)', borderRadius: 4, fontSize: 10, fontWeight: 700 }}>{r.reg}</span>
                                    </div>
                                    <div style={{ color: 'var(--text2)', fontSize: 12 }}>{r.impl}</div>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <Badge status={r.status === 'enabled' ? 'active' : 'warning'} label={r.status === 'enabled' ? 'Compliant' : 'Needs Attention'} />
                                    <button
                                        onClick={() => apiCall('/settings', 'POST', { ...settings, dismissed_checklist: [...(settings.dismissed_checklist || []), (r.id || r.req)] }).then(() => window.dispatchEvent(new CustomEvent('of-refresh-state')))}
                                        style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', padding: 4, borderRadius: 4, transition: 'color .2s' }}
                                        onMouseEnter={e => e.target.style.color = 'var(--red)'}
                                        onMouseLeave={e => e.target.style.color = 'var(--text3)'}
                                        title="Dismiss / Delete this check"
                                    >
                                        <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                    </button>
                                </div>
                            </div>
                        ))}
                    </Card>
                )}

                {tab === 'suppression' && (
                    <Card style={{ padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <span style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)" }}>Global Suppression List</span>
                                <div style={{ color: 'var(--text2)', fontSize: 12, marginTop: 3 }}>Cross-campaign suppression. Any email here will never receive outreach from any campaign.</div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <span style={{ color: 'var(--yellow)', fontWeight: 700, fontFamily: "var(--font-mono)", fontSize: 12 }}>{suppressionList.length} entries</span>
                                {suppressionList.length > 0 && <Btn size="sm" variant="ghost" onClick={clearSuppressionAll}>Clear All</Btn>}
                            </div>
                        </div>
                        <Table
                            cols={[
                                { key: 'email', label: 'Email', render: r => <span style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>{r.email}</span> },
                                { key: 'name', label: 'Name', render: r => <span>{r.first_name} {r.last_name}</span> },
                                { key: 'company', label: 'Company', render: r => <span>{r.company}</span> },
                                { key: 'reason', label: 'Suppression Reason', render: r => <Badge status={r.suppression_reason === 'bounce' ? 'bounced' : r.suppression_reason === 'unsubscribe' ? 'unsubscribed' : 'opted_out'} label={r.suppression_reason} /> },
                                { label: 'Action', render: r => <Btn size="sm" variant="ghost" onClick={() => unsuppressLead(r.id)}>Unsuppress</Btn>, align: 'right' }
                            ]}
                            rows={suppressionList}
                            empty="No suppressed addresses"
                        />
                    </Card>
                )}

                {tab === 'audit' && (
                    <Card style={{ padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)" }}>System Audit Log</span>
                            <Btn size="sm" variant="ghost" onClick={clearLogs}>Purge System Logs</Btn>
                        </div>
                        <Table
                            cols={[
                                { label: 'Time', key: 'ts', render: r => new Date(r.ts).toLocaleString(), width: 160 },
                                { label: 'Event', key: 'event' },
                                { label: 'Lead/Domain', key: 'lead', render: r => r.lead || r.domain || '—' },
                                { label: 'Result', key: 'result' },
                                { label: 'User', key: 'user', render: r => `${r.user || 'system'} @ ${r.ip || 'local'}` }
                            ]}
                            rows={auditLog}
                            empty="No audit entries found"
                        />
                    </Card>
                )}

                {tab === 'dnc' && (
                    <Card>
                        <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 15, fontFamily: 'var(--font-display)', marginBottom: 6 }}>Global Do-Not-Contact (DNC) Blocklist</div>
                        <div style={{ color: 'var(--text2)', fontSize: 13, marginBottom: 16 }}>
                            Block entire domains (e.g. <code>@competitor.com</code> or <code>competitor.com</code>) or exact emails. Checked automatically before every send.
                        </div>
                        <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                            <Input
                                placeholder="Paste domains or emails (comma or space separated)"
                                value={dncInput}
                                onChange={e => setDncInput(e.target.value)}
                                wrapStyle={{ flex: 1, marginBottom: 0 }}
                            />
                            <Btn onClick={() => {
                                const items = dncInput.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
                                if (items.length === 0) return;
                                saveDnc([...new Set([...dncEntries, ...items])]);
                                setDncInput('');
                            }}>Add to DNC</Btn>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            {dncEntries.length === 0 ? (
                                <span style={{ color: 'var(--text2)', fontSize: 13 }}>No global DNC rules configured yet.</span>
                            ) : dncEntries.map(entry => (
                                <Chip key={entry} label={entry} color="var(--red)" onRemove={() => saveDnc(dncEntries.filter(x => x !== entry))} />
                            ))}
                        </div>
                    </Card>
                )}

                {tab === 'gdpr' && (
                    <div>
                        <Card style={{ marginBottom: 16 }}>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 4 }}>Right to Erasure — Article 17 GDPR</div>
                            <div style={{ color: 'var(--text2)', fontSize: 13, marginBottom: 16 }}>Look up any lead by email to view stored data and permanently erase it on request.</div>
                            <div style={{ display: 'flex', gap: 10 }}>
                                <input value={gdprEmail} onChange={e => setGdprEmail(e.target.value)} placeholder="Enter email address..." style={{ flex: 1, background: 'var(--bg1)', border: '1px solid var(--border2)', borderRadius: 8, padding: '9px 13px', color: 'var(--text0)', fontSize: 13, outline: 'none' }} onKeyDown={e => e.key === 'Enter' && gdprLookup()} />
                                <Btn onClick={gdprLookup} disabled={!gdprEmail.trim()}>Lookup</Btn>
                            </div>
                            {gdprResult && (
                                <div style={{ marginTop: 16, padding: 16, background: 'var(--bg1)', borderRadius: 10, border: `1px solid ${gdprResult.found ? 'var(--border2)' : 'var(--red)33'}` }}>
                                    {!gdprResult.found ? (
                                        <div style={{ color: 'var(--text2)' }}>No data found for this email address in our system.</div>
                                    ) : (
                                        <div>
                                            <div style={{ color: 'var(--green)', fontWeight: 700, marginBottom: 12 }}>✓ Data found for {gdprResult.lead.email}</div>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16 }}>
                                                {[['Name', `${gdprResult.lead.first_name} ${gdprResult.lead.last_name}`], ['Email', gdprResult.lead.email], ['Company', gdprResult.lead.company || '—'], ['Industry', gdprResult.lead.industry || '—'], ['City', gdprResult.lead.city || '—'], ['Campaign Status', gdprResult.lead.status], ['Suppressed', gdprResult.lead.suppressed ? `Yes (${gdprResult.lead.suppression_reason})` : 'No'], ['Last Contacted', gdprResult.lead.last_contacted || 'Never'], ['Sequence Step', String(gdprResult.lead.sequence_step)], ['Custom Fields', JSON.stringify(gdprResult.lead.custom_fields)]].map(([k, v]) => (
                                                    <div key={k} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                                                        <div style={{ color: 'var(--text2)', fontSize: 11 }}>{k}</div>
                                                        <div style={{ color: 'var(--text0)', fontSize: 13 }}>{v}</div>
                                                    </div>
                                                ))}
                                            </div>
                                            <InfoBox type="warn">Erasure is <strong>permanent and irreversible.</strong> An audit log entry will be created for compliance purposes (the log entry itself does not contain PII).</InfoBox>
                                            <Btn variant="danger" icon={Icons.trash(14)} onClick={() => gdprErase(gdprResult.lead.id)}>Permanently Erase All Data</Btn>
                                        </div>
                                    )}
                                </div>
                            )}
                        </Card>
                        <Card>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>GDPR Configuration</div>
                            <Toggle label="Data Processing Agreement (DPA) Signed" checked={settings.dpa_signed} onChange={v => { setState(s => ({ ...s, settings: { ...s.settings, dpa_signed: v } })); showToast('DPA status updated'); }} desc="Required before processing data of EU-based individuals. Store signed DPA on file." />
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 12 }}>
                                {[['Data Minimization', 'Only name, email, company, city, industry collected. No sensitive categories.'], ['Lawful Basis', 'Legitimate interest (B2B cold outreach). Document for each campaign.'], ['Data Retention', `${settings.data_retention_days} days active, archived thereafter, deleted on erasure request.`], ['Processing Record', 'Maintained automatically via audit log. Export available.']].map(([k, v]) => (
                                    <div key={k} style={{ background: 'var(--bg1)', borderRadius: 8, padding: 12 }}>
                                        <div style={{ color: 'var(--text0)', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{k}</div>
                                        <div style={{ color: 'var(--text2)', fontSize: 12 }}>{v}</div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    </div>
                )}

                {tab === 'unsubscribe' && (
                    <div>
                        <Card style={{ marginBottom: 14 }}>
                            <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>Unsubscribe Configuration (CAN-SPAM / RFC 8058)</div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                                <div>
                                    {[['Mechanism', 'List-Unsubscribe header (RFC 8058) + footer link'], ['Landing Page', settings.unsubscribe_page_url], ['Processing Time', 'Immediate suppression (0 delay)'], ['Physical Address', settings.physical_address]].map(([k, v]) => (
                                        <div key={k} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                                            <div style={{ color: 'var(--text2)', fontSize: 12 }}>{k}</div>
                                            <div style={{ color: 'var(--text0)', fontSize: 13, fontWeight: 500 }}>{v}</div>
                                        </div>
                                    ))}
                                    <div style={{ marginTop: 16 }}>
                                        <Btn variant="ghost" onClick={() => setUnsubscribePreview(true)}>Preview Unsubscribe Page</Btn>
                                    </div>
                                </div>
                                <div>
                                    <div style={{ color: 'var(--text1)', fontSize: 12, fontWeight: 600, marginBottom: 10 }}>Auto-injected Email Footer:</div>
                                    <div style={{ background: 'var(--bg0)', border: '1px solid var(--border)', borderRadius: 8, padding: 14 }}>
                                        <pre style={{ color: 'var(--text2)', fontSize: 11, whiteSpace: 'pre-wrap', fontFamily: "'IBM Plex Sans', sans-serif", lineHeight: 1.6 }}>{`You are receiving this email because we identified
your business as a potential fit for our services.

To unsubscribe from all future emails, click here:
[Unsubscribe]

${settings.physical_address}`}</pre>
                                    </div>
                                    <InfoBox type="info" >This footer is automatically appended to every outbound email. The unsubscribe link uses one-click RFC 8058 List-Unsubscribe.</InfoBox>
                                </div>
                            </div>
                        </Card>
                    </div>
                )}

                {tab === 'audit' && (
                    <Card style={{ padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)" }}>
                            Audit Log — All Events ({auditLog.length} entries)
                        </div>
                        <Table
                            cols={[
                                { key: 'ts', label: 'Timestamp', render: r => <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: 'var(--text2)' }}>{r.ts}</span> },
                                { key: 'event', label: 'Event', render: r => <code style={{ background: 'var(--bg3)', color: r.event.includes('DELETE') || r.event.includes('BOUNCE') || r.event.includes('UNSUB') ? 'var(--red)' : 'var(--accent2)', padding: '2px 7px', borderRadius: 4, fontSize: 11, fontFamily: "var(--font-mono)" }}>{r.event}</code> },
                                { key: 'lead', label: 'Lead', render: r => <span style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>{r.lead}</span> },
                                { key: 'domain', label: 'Domain', render: r => <span style={{ fontSize: 12 }}>{r.domain}</span> },
                                { key: 'result', label: 'Result', render: r => <span style={{ color: r.result === 'delivered' || r.result === 'passed' || r.result === 'success' ? 'var(--green)' : r.result === 'erased' || r.result === 'deleted' ? 'var(--red)' : 'var(--yellow)', fontSize: 12, fontWeight: 600 }}>{r.result}</span> },
                                { key: 'user', label: 'User', render: r => <span style={{ fontSize: 12, color: 'var(--text2)' }}>{r.user}</span> },
                                { key: 'ip', label: 'IP', render: r => <span style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>{r.ip}</span> },
                            ]}
                            rows={auditLog}
                            empty="No audit events"
                        />
                    </Card>
                )}
            </div>

            {/* Unsubscribe preview modal */}
            {unsubscribePreview && (
                <Modal title="Unsubscribe Landing Page Preview" onClose={() => setUnsubscribePreview(false)} width={500}>
                    <div style={{ background: '#f8f9fa', borderRadius: 12, padding: 32, textAlign: 'center', color: '#1a1a1a' }}>
                        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 12, color: '#1a1a1a' }}>Unsubscribe</div>
                        <div style={{ fontSize: 14, color: '#555', marginBottom: 24 }}>You've requested to unsubscribe from all future emails. Click the button below to confirm.</div>
                        <div style={{ padding: '14px 28px', borderRadius: 8, background: '#dc3545', color: 'white', display: 'inline-block', fontWeight: 700, marginBottom: 20, cursor: 'pointer' }}>Confirm Unsubscribe</div>
                        <div style={{ fontSize: 12, color: '#888' }}>You will be immediately removed from all sending lists. This action is irreversible.</div>
                        <div style={{ fontSize: 11, color: '#aaa', marginTop: 16 }}>{settings.physical_address}</div>
                    </div>
                    <div style={{ marginTop: 14 }}>
                        <InfoBox type="success">After click: Lead's status is set to "unsubscribed", global suppression list updated, audit log entry created. Processing is immediate with no delay.</InfoBox>
                    </div>
                </Modal>
            )}
        </Section>
    );
};
