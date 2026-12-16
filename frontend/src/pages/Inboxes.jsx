import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Inboxes = ({ state, setState, showToast, apiCall, searchTerm, confirm }) => {
    const { inboxes, domains } = state;
    const [modal, setModal] = useState(null);
    const [form, setForm] = useState({
        email: '', display_name: '', domainId: '', provider: 'Google Workspace',
        smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_user: '', smtp_pass: '',
        imap_host: 'imap.gmail.com', imap_port: 993, daily_limit: 35
    });

    const [verifying, setVerifying] = useState(false);
    const [testingAll, setTestingAll] = useState(false);
    const [bulkCsv, setBulkCsv] = useState('');
    const [bulkLoading, setBulkLoading] = useState(false);

    const testAllInboxes = async () => {
        setTestingAll(true);
        try {
            const res = await apiCall('/inboxes/test-all', 'POST');
            showToast(`SMTP Check: ${res.passed}/${res.total} inboxes connected`, res.passed === res.total ? 'success' : 'warning');
        } catch { }
        setTestingAll(false);
    };

    const handleBulkCsvFile = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => setBulkCsv(String(ev.target?.result || ''));
        reader.readAsText(file);
    };

    const submitBulkInboxes = async () => {
        const lines = bulkCsv.trim().split(/\r?\n/).filter(Boolean);
        if (lines.length < 2) { showToast('Provide a CSV header row and at least one inbox row', 'error'); return; }
        const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
        const rows = lines.slice(1).map(line => {
            const vals = line.split(',').map(v => v.trim());
            const obj = {};
            headers.forEach((h, idx) => { obj[h] = vals[idx] || ''; });
            return obj;
        });
        setBulkLoading(true);
        try {
            const res = await apiCall('/inboxes/bulk', 'POST', { rows });
            showToast(`Imported ${res.created} inbox(es) (${res.skipped} skipped)`);
            setModal(null);
            setBulkCsv('');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch { }
        setBulkLoading(false);
    };

    const F = (k, v) => setForm(f => ({ ...f, [k]: v }));

    const addInbox = async () => {
        if (!form.email || !form.display_name || !form.domainId) { showToast('All fields required', 'error'); return; }
        setVerifying(true);
        try {
            // 1. Live Handshake Verification
            showToast('Initiating Cryptographic Handshake...', 'info');
            await apiCall('/inboxes/test-connection', 'POST', form);

            // 2. Finalize Registration
            await apiCall('/inboxes', 'POST', {
                ...form,
                status: 'warming', warmup_day: 0, warmup_complete: false,
                sent_today: 0, health_score: 0.1, imap_idle: form.provider === 'Google Workspace',
                last_reply_check: new Date().toISOString()
            });
            showToast('Identity Authenticated & Active ✓');
            setModal(null);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            showToast(e.message || 'Authentication Failed. Check credentials or App Password.', 'error');
        } finally {
            setVerifying(false);
        }
    };

    const [editInbox, setEditInbox] = useState(null);

    const updateInbox = async () => {
        if (!editInbox) return;
        try {
            await apiCall(`/inboxes/${editInbox.id}`, 'PATCH', {
                daily_limit: parseInt(editInbox.daily_limit) || 35,
                display_name: editInbox.display_name,
                signature: editInbox.signature || '',
                auto_ramp: editInbox.auto_ramp !== false
            });
            showToast('Identity updated');
            setEditInbox(null);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const toggleInbox = async (inbox) => {
        try {
            const newStatus = inbox.status === 'paused' ? (inbox.warmup_complete ? 'active' : 'warming') : 'paused';
            await apiCall(`/inboxes/${inbox.id}`, 'PATCH', { status: newStatus });
            showToast(`Identity ${newStatus === 'paused' ? 'paused' : 'resumed'}`);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const delInbox = async (id) => {
        const ok = await confirm({ title: 'Remove Identity', message: 'Permanently remove this email identity? Its warmup history and connection settings will be lost.' });
        if (!ok) return;
        try {
            await apiCall(`/inboxes/${id}`, 'DELETE');
            showToast('Identity removed');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const providerHelperText = {
        'Google Workspace': "For Google Workspace, your SMTP User is your full email. For Auth Token, you MUST use a 16-character 'App Password' from Google Security settings. Standard passwords will be rejected.",
        'Microsoft 365': "For Microsoft 365, ensure 'Authenticated SMTP' is enabled in the Admin Center. Use your email as SMTP User and your login password (or App Password if MFA is on) as Auth Token.",
        'Outlook.com': "For Outlook, use your standard email as SMTP User. If you have 2FA, generate an App Password for the Auth Token field.",
        'Zoho Mail': "For Zoho, use your email as SMTP User. For Auth Token, use an App Password generated in your Zoho account security tab.",
        'Yahoo Mail': "For Yahoo, use your email as SMTP User. You must generate an App Password from the 'Account Security' page to use as your Auth Token.",
        'Hostinger': "For Hostinger, use your full email as SMTP User and your mailbox password as the Auth Token. Hostinger uses Port 465 with SSL for secure transmission.",
        'iCloud Mail': "For iCloud, use your Apple ID email as SMTP User and generate an 'App-Specific Password' for the Auth Token field.",
        'Namecheap Private Email': "For Namecheap, use your standard email and mailbox password as SMTP User and Auth Token.",
        'Mailgun SMTP': "For Mailgun, use your SMTP login (e.g., postmaster@domain) as SMTP User and the generated SMTP password as Auth Token.",
        'SendGrid SMTP': "For SendGrid, use exactly 'apikey' as the SMTP User and your API Key as the Auth Token.",
        'Amazon SES': "For AWS SES, use your generated SMTP credentials (not IAM keys). The SMTP User is the username and Auth Token is the password from the SES Console.",
        'Brevo (Sendinblue)': "For Brevo, use your login email as SMTP User and your SMTP Key as the Auth Token, found in the 'SMTP & API' section.",
        'Postmark': "For Postmark, use your Server API Token as BOTH the SMTP User and the Auth Token (or use 'postmark' as user).",
        'SMTP/IMAP': "For custom providers, enter your server details manually. Usually your email is the SMTP User and your standard password is the Auth Token."
    };

    return (
        <Section
            title="Identity Management"
            sub="Authenticated sender profiles and transmission endpoints"
            action={
                <div style={{ display: 'flex', gap: 10 }}>
                    <Btn variant="secondary" onClick={testAllInboxes} loading={testingAll}>Test All SMTP</Btn>
                    <Btn variant="secondary" onClick={() => setModal('bulk')} icon={Icons.upload(14)}>Bulk CSV Import</Btn>
                    <Btn onClick={() => setModal('add')} icon="＋">Add Identity</Btn>
                </div>
            }
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 20 }}>
                {inboxes.filter(i => !searchTerm || (i.email + ' ' + i.display_name).toLowerCase().includes(searchTerm.toLowerCase())).map(i => {
                    const healthColor = i.health_score > 0.8 ? 'var(--green)' : i.health_score > 0.5 ? 'var(--yellow)' : 'var(--red)';

                    return (
                        <Card key={i.id} style={{ padding: 24 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                                    <div style={{ width: 42, height: 42, borderRadius: 10, background: 'var(--bg3)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>{Icons.mail(18)}</div>
                                    <div>
                                        <div style={{ color: 'var(--text0)', fontWeight: 800, fontSize: 15 }}>{i.display_name}</div>
                                        <div style={{ color: 'var(--text2)', fontSize: 12, marginTop: 2 }}>{i.email}</div>
                                    </div>
                                </div>
                                <Badge status={i.status} />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
                                <div style={{ background: 'var(--bg3)', padding: '12px 16px', borderRadius: 12, border: '1px solid var(--border)' }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', marginBottom: 6 }}>Warmup Progress</div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                        <div style={{ fontSize: 16, fontWeight: 800, color: i.warmup_complete ? 'var(--green)' : 'var(--yellow)' }}>
                                            {i.warmup_complete ? '100%' : `${Math.round((i.warmup_day / 21) * 100)}%`}
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <ProgressBar value={i.warmup_day} max={21} color={i.warmup_complete ? 'var(--green)' : 'var(--yellow)'} height={4} />
                                        </div>
                                    </div>
                                </div>
                                <div style={{ background: 'var(--bg3)', padding: '12px 16px', borderRadius: 12, border: '1px solid var(--border)' }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', marginBottom: 6 }}>Health Score</div>
                                    <div style={{ fontSize: 16, fontWeight: 800, color: healthColor }}>
                                        {Math.round(i.health_score * 100)}/100
                                    </div>
                                </div>
                            </div>

                            <div style={{ marginBottom: 20 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, marginBottom: 8 }}>
                                    <span style={{ color: 'var(--text2)' }}>Daily Capacity Usage</span>
                                    <span style={{ color: 'var(--text1)' }}>{i.sent_today} / {i.daily_limit}</span>
                                </div>
                                <ProgressBar value={i.sent_today} max={i.daily_limit} color="var(--accent)" height={6} />
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, marginTop: 12 }}>
                                    <span style={{ color: 'var(--text2)' }}>Total Replies Engaged</span>
                                    <span style={{ color: 'var(--green)' }}>{i.replied || 0}</span>
                                </div>
                            </div>

                            <div style={{ background: 'var(--bg3)', borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <div style={{ width: 6, height: 6, borderRadius: '50%', background: i.imap_idle ? 'var(--green)' : 'var(--text3)' }} />
                                    <span style={{ fontSize: 11, color: 'var(--text2)', fontWeight: 600 }}>IMAP IDLE Status</span>
                                </div>
                                <span style={{ fontSize: 10, color: i.imap_idle ? 'var(--green)' : 'var(--text3)', fontWeight: 800 }}>{i.imap_idle ? 'REAL-TIME' : 'POLLING'}</span>
                            </div>

                            <div style={{ display: 'flex', gap: 10 }}>
                                <Btn size="sm" variant={i.status === 'paused' ? 'success' : 'warning'} onClick={() => toggleInbox(i)} style={{ flex: 1 }}>
                                    {i.status === 'paused' ? 'Resume Identity' : 'Pause Identity'}
                                </Btn>
                                <Btn size="sm" variant="secondary" onClick={() => setEditInbox({ ...i })}>Edit</Btn>
                                <Btn size="sm" variant="danger" onClick={() => delInbox(i.id)} icon={Icons.trash(14)} />
                            </div>
                        </Card>
                    );
                })}
            </div>

            {modal === 'add' && (
                <Modal title="Initialize Identity" subtitle="Secure authentication via AES-256-GCM protocols" onClose={() => setModal(null)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                            <Input label="Sender Address" placeholder="alex@company.com" value={form.email} onChange={e => F('email', e.target.value)} />
                            <Input label="Friendly Name" placeholder="Alex Rivera" value={form.display_name} onChange={e => F('display_name', e.target.value)} />
                        </div>
                        <Select label="Parent Domain" value={form.domainId} onChange={e => F('domainId', e.target.value)} options={[{ value: '', label: 'Select Domain...' }, ...domains.filter(d => d.spf_verified && d.dkim_verified).map(d => ({ value: d.id, label: d.domain_name }))]} />
                        <Select label="Service Provider" value={form.provider} onChange={e => {
                            const p = e.target.value;
                            F('provider', p);
                            if (p === 'Google Workspace') { F('smtp_host', 'smtp.gmail.com'); F('smtp_port', 587); F('imap_host', 'imap.gmail.com'); F('imap_port', 993); }
                            else if (p === 'Microsoft 365') { F('smtp_host', 'smtp.office365.com'); F('smtp_port', 587); F('imap_host', 'outlook.office365.com'); F('imap_port', 993); }
                            else if (p === 'Outlook.com') { F('smtp_host', 'smtp-mail.outlook.com'); F('smtp_port', 587); F('imap_host', 'imap-mail.outlook.com'); F('imap_port', 993); }
                            else if (p === 'Zoho Mail') { F('smtp_host', 'smtp.zoho.com'); F('smtp_port', 587); F('imap_host', 'imap.zoho.com'); F('imap_port', 993); }
                            else if (p === 'Yahoo Mail') { F('smtp_host', 'smtp.mail.yahoo.com'); F('smtp_port', 587); F('imap_host', 'imap.mail.yahoo.com'); F('imap_port', 993); }
                            else if (p === 'Hostinger') { F('smtp_host', 'smtp.hostinger.com'); F('smtp_port', 465); F('imap_host', 'imap.hostinger.com'); F('imap_port', 993); }
                            else if (p === 'iCloud Mail') { F('smtp_host', 'smtp.mail.me.com'); F('smtp_port', 587); F('imap_host', 'imap.mail.me.com'); F('imap_port', 993); }
                            else if (p === 'Mailgun SMTP') { F('smtp_host', 'smtp.mailgun.org'); F('smtp_port', 587); F('imap_host', ''); F('imap_port', 993); }
                            else if (p === 'SendGrid SMTP') { F('smtp_host', 'smtp.sendgrid.net'); F('smtp_port', 587); F('imap_host', ''); F('imap_port', 993); }
                            else if (p === 'Amazon SES') { F('smtp_host', 'email-smtp.us-east-1.amazonaws.com'); F('smtp_port', 587); F('imap_host', ''); F('imap_port', 993); }
                            else if (p === 'Brevo (Sendinblue)') { F('smtp_host', 'smtp-relay.brevo.com'); F('smtp_port', 587); F('imap_host', ''); F('imap_port', 993); }
                            else if (p === 'Postmark') { F('smtp_host', 'smtp.postmarkapp.com'); F('smtp_port', 587); F('imap_host', ''); F('imap_port', 993); }
                            else if (p === 'Namecheap Private Email') { F('smtp_host', 'mail.privateemail.com'); F('smtp_port', 587); F('imap_host', 'mail.privateemail.com'); F('imap_port', 993); }
                        }} options={[
                            { value: 'Google Workspace', label: 'Google Workspace' },
                            { value: 'Microsoft 365', label: 'Microsoft 365' },
                            { value: 'Outlook.com', label: 'Outlook.com' },
                            { value: 'Zoho Mail', label: 'Zoho Mail' },
                            { value: 'Yahoo Mail', label: 'Yahoo Mail' },
                            { value: 'Hostinger', label: 'Hostinger Email' },
                            { value: 'iCloud Mail', label: 'iCloud Mail' },
                            { value: 'Namecheap Private Email', label: 'Namecheap Private Email' },
                            { value: 'Mailgun SMTP', label: 'Mailgun SMTP Relay' },
                            { value: 'SendGrid SMTP', label: 'SendGrid SMTP Relay' },
                            { value: 'Amazon SES', label: 'Amazon SES' },
                            { value: 'Brevo (Sendinblue)', label: 'Brevo (Sendinblue)' },
                            { value: 'Postmark', label: 'Postmark' },
                            { value: 'SMTP/IMAP', label: 'Custom SMTP/IMAP' },
                        ]} />
                        {form.provider && providerHelperText[form.provider] && (
                            <InfoBox type="info">
                                <strong>{form.provider} Setup:</strong> {providerHelperText[form.provider]}
                            </InfoBox>
                        )}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                            <Input label="SMTP User" value={form.smtp_user} onChange={e => F('smtp_user', e.target.value)} placeholder="yourname@domain.com" />
                            <Input label="Auth Token" type="password" value={form.smtp_pass} onChange={e => F('smtp_pass', e.target.value)} placeholder="Password or App Token" />
                        </div>
                        {(form.provider === 'SMTP/IMAP' || form.provider === 'Amazon SES') && (
                            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 2fr 1fr', gap: 10 }}>
                                <Input label="SMTP Host" value={form.smtp_host} onChange={e => F('smtp_host', e.target.value)} placeholder="smtp.yourdomain.com" />
                                <Input label="SMTP Port" type="number" value={form.smtp_port} onChange={e => F('smtp_port', +e.target.value)} placeholder="587" />
                                <Input label="IMAP Host" value={form.imap_host} onChange={e => F('imap_host', e.target.value)} placeholder="imap.yourdomain.com" />
                                <Input label="IMAP Port" type="number" value={form.imap_port} onChange={e => F('imap_port', +e.target.value)} placeholder="993" />
                            </div>
                        )}

                        {form.provider === 'Google Workspace' && (
                            <InfoBox type="warning">
                                <strong>Google Requirement:</strong> You must use a 16-character <strong>App Password</strong>.
                                <br /><a href="https://myaccount.google.com/apppasswords" target="_blank" style={{ color: 'inherit' }}>Generate one here ↗</a>
                            </InfoBox>
                        )}
                        {form.provider === 'Hostinger' && (
                            <InfoBox type="info">
                                <strong>Hostinger Settings:</strong> Host: <code>smtp.hostinger.com</code> (Port: 465 SSL).
                                <br />Ensure SMTP and IMAP are enabled in your Hostinger Email Panel.
                            </InfoBox>
                        )}
                        {form.provider === 'Microsoft 365' && (
                            <InfoBox type="warning">
                                <strong>M365 Requirement:</strong> Enable 'Authenticated SMTP' in the Microsoft 365 Admin Center for this user.
                            </InfoBox>
                        )}
                        <InfoBox type="success">
                            Encryption active. Your credentials are never stored in plaintext and are isolated from lead data.
                        </InfoBox>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                            <Btn variant="secondary" onClick={() => setModal(null)} disabled={verifying}>Cancel</Btn>
                            <Btn onClick={addInbox} loading={verifying}>{verifying ? 'Verifying Credentials...' : 'Activate Identity'}</Btn>
                        </div>
                    </div>
                </Modal>
            )}

            {modal === 'bulk' && (
                <Modal title="Bulk Import Inboxes (CSV)" subtitle="Upload or paste multiple SMTP/IMAP accounts at once" onClose={() => setModal(null)} width={600}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <InfoBox type="info">
                            Required CSV columns: <code>email,display_name,smtp_host,smtp_port,smtp_user,smtp_pass,imap_host,imap_port,daily_limit</code>. Domains must already be added in Domains.
                        </InfoBox>
                        <input type="file" accept=".csv" onChange={handleBulkCsvFile} style={{ fontSize: 13 }} />
                        <Textarea
                            label="CSV Data"
                            rows={6}
                            value={bulkCsv}
                            onChange={e => setBulkCsv(e.target.value)}
                            placeholder={"email,display_name,smtp_host,smtp_port,smtp_user,smtp_pass,imap_host,imap_port,daily_limit\nalex@domain.com,Alex,smtp.gmail.com,587,alex@domain.com,app-pass,imap.gmail.com,993,35"}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                            <Btn variant="secondary" onClick={() => setModal(null)}>Cancel</Btn>
                            <Btn onClick={submitBulkInboxes} loading={bulkLoading}>Import Inboxes</Btn>
                        </div>
                    </div>
                </Modal>
            )}

            {editInbox && (
                <Modal title="Edit Identity" subtitle="Update inbox configuration" onClose={() => setEditInbox(null)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <Input label="Friendly Name" value={editInbox.display_name} onChange={e => setEditInbox({ ...editInbox, display_name: e.target.value })} />
                        <Input label="Daily Sending Limit" type="number" value={editInbox.daily_limit} onChange={e => setEditInbox({ ...editInbox, daily_limit: e.target.value })} />
                        <Textarea label="Email Signature (auto-appended to outbound & Unibox replies)" rows={3} value={editInbox.signature || ''} onChange={e => setEditInbox({ ...editInbox, signature: e.target.value })} placeholder={"Best,\nAlex Chen · Growth Lead"} />
                        <Toggle checked={editInbox.auto_ramp !== false} onChange={v => setEditInbox({ ...editInbox, auto_ramp: v })} label="Auto-Ramp Warmup Daily Limit (5 → 10 → 20 → 35/day)" />
                        <div style={{ fontSize: 11, color: 'var(--text3)' }}>Recommended: Start with 5-10/day during warmup, increase to 30-50/day after 21 days.</div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 8 }}>
                            <Btn variant="secondary" onClick={() => setEditInbox(null)}>Cancel</Btn>
                            <Btn onClick={updateInbox}>Save Changes</Btn>
                        </div>
                    </div>
                </Modal>
            )}
        </Section>
    );
};
