import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Users = ({ state, setState, showToast, apiCall, confirm }) => {
    const { users } = state;
    const [modal, setModal] = useState(false);
    const [form, setForm] = useState({ name: '', email: '', password: '', role: 'viewer' });
    const [inviteErr, setInviteErr] = useState('');
    const [inviting, setInviting] = useState(false);

    const ROLES = [
        { id: 'admin', label: 'Administrator', desc: 'Full infrastructure access + compliance control' },
        { id: 'campaign_manager', label: 'Campaign Manager', desc: 'Sequence and Lead management only' },
        { id: 'viewer', label: 'Analytics Viewer', desc: 'Read-only access to performance data' },
    ];

    const addUser = async () => {
        setInviteErr('');
        if (!form.name.trim() || !form.email.trim() || !form.password) { setInviteErr('All fields are required.'); return; }
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) { setInviteErr('Please enter a valid email address.'); return; }
        if (form.password.length < 8) { setInviteErr('Password must be at least 8 characters.'); return; }
        setInviting(true);
        try {
            await apiCall('/users', 'POST', { ...form, active: true });
            showToast(`User ${form.name} invited successfully`);
            setModal(false);
            setForm({ name: '', email: '', password: '', role: 'viewer' });
            setInviteErr('');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) {
            // Show error inline inside the modal instead of letting it disappear
            setInviteErr(e.message || 'Failed to create user.');
        }
        setInviting(false);
    };

    const toggleUser = async (user) => {
        try {
            await apiCall(`/users/${user.id}`, 'PATCH', { active: !user.active });
            showToast(user.active ? 'User suspended' : 'User restored');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const changeRole = async (id, role) => {
        try {
            await apiCall(`/users/${id}`, 'PATCH', { role });
            showToast('User role updated');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    const deleteUser = async (id) => {
        const ok = await confirm({ title: 'Revoke User Access', message: 'Permanently remove this user? They will lose all access to the infrastructure panel.', confirmLabel: 'Remove User' });
        if (!ok) return;
        try {
            await apiCall(`/users/${id}`, 'DELETE');
            showToast('User deleted');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
        } catch (e) { }
    };

    return (
        <Section title="Users & RBAC" sub="Role-based access control. Admin · Campaign Manager · Viewer."
            action={<Btn onClick={() => setModal(true)}>+ Invite User</Btn>}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16 }}>
                <Card>
                    <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 14, fontFamily: "var(--font-mono)", marginBottom: 14 }}>Role Definitions</div>
                    {ROLES.map(r => (
                        <div key={r.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
                                <Badge status={r.id} label={r.label} />
                            </div>
                            <div style={{ color: 'var(--text2)', fontSize: 12 }}>{r.desc}</div>
                            <div style={{ color: 'var(--text3)', fontSize: 11, marginTop: 4 }}>Users with this role: {users.filter(u => u.role === r.id).length}</div>
                        </div>
                    ))}
                </Card>

                <div>
                    <Card style={{ padding: 0, overflow: 'hidden' }}>
                        <Table
                            cols={[
                                { key: 'name', label: 'Name', render: r => <span style={{ fontWeight: 600 }}>{r.name}</span> },
                                { key: 'email', label: 'Email', render: r => <span style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>{r.email}</span> },
                                {
                                    key: 'role', label: 'Role', render: r => (
                                        <select value={r.role} onChange={e => changeRole(r.id, e.target.value)} style={{ background: 'var(--bg3)', border: '1px solid var(--border2)', borderRadius: 6, padding: '4px 8px', color: 'var(--text0)', fontSize: 12, cursor: 'pointer' }}>
                                            <option value="admin">Admin</option>
                                            <option value="campaign_manager">Campaign Manager</option>
                                            <option value="viewer">Viewer</option>
                                        </select>
                                    )
                                },
                                { key: 'status', label: 'Status', render: r => <Badge status={r.active ? 'active' : 'paused'} label={r.active ? 'Active' : 'Suspended'} /> },
                                { key: 'created', label: 'Created', render: r => <span style={{ fontSize: 12 }}>{new Date(r.createdAt || Date.now()).toLocaleDateString()}</span> },
                                {
                                    key: 'actions', label: 'Actions', render: r => (
                                        <div style={{ display: 'flex', gap: 6 }}>
                                            <Btn size="sm" variant="ghost" onClick={() => toggleUser(r)}>{r.active ? 'Suspend' : 'Restore'}</Btn>
                                            <Btn size="sm" variant="danger" onClick={() => deleteUser(r.id)}>Delete</Btn>
                                        </div>
                                    )
                                },
                            ]}
                            rows={users}
                        />
                    </Card>
                </div>
            </div>

            {modal && (
                <Modal title="Invite User" onClose={() => { setModal(false); setInviteErr(''); }} width={460}>
                    {inviteErr && <InfoBox type="error">{inviteErr}</InfoBox>}
                    <Input label="Full Name *" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                    <Input label="Email Address *" type="email" value={form.email} onChange={e => { setForm(f => ({ ...f, email: e.target.value })); setInviteErr(''); }} />
                    <Input label="Temporary Password *" type="password" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} helper={`Min 8 characters${form.password ? ` · ${form.password.length} chars` : ''}`} />
                    <Select label="Role" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} options={ROLES.map(r => ({ value: r.id, label: r.label }))} />
                    <InfoBox type="info">Password is hashed with bcrypt (cost 12) before storage. Plain text is never logged or stored.</InfoBox>
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                        <Btn variant="ghost" onClick={() => { setModal(false); setInviteErr(''); }}>Cancel</Btn>
                        <Btn onClick={addUser} loading={inviting}>Create User</Btn>
                    </div>
                </Modal>
            )}
        </Section>
    );
};
