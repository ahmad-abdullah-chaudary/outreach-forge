import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Badge, Chip, Btn, Card, Section, Stat, Input, Textarea, Select, Toggle, Modal, Tabs, Table, ProgressBar, InfoBox } from "../components/UI";
import { Icons } from "../components/Icons";
import { uid, today, fmtNum, fmtPct, clamp, BASE_URL, statusMeta } from "../utils/constants";

export const Sequences = ({ state, setState, showToast, apiCall, confirm }) => {
    const { sequences } = state;
    const [selId, setSelId] = useState(sequences[0]?.id);
    const [editStep, setEditStep] = useState(null);
    const [newSeqModal, setNewSeqModal] = useState(false);
    const [newSeqName, setNewSeqName] = useState('');
    const [previewModal, setPreviewModal] = useState(null);
    const [spinSeed, setSpinSeed] = useState(0);
    const [aiModal, setAiModal] = useState(false);
    const [aiForm, setAiForm] = useState({ offer: '', icp: 'B2B Founders & Heads of Growth', tone: 'conversational, concise', stepsCount: 3 });
    const [aiBusy, setAiBusy] = useState(false);

    const generateAISequence = async () => {
        if (!aiForm.offer.trim()) { showToast('Describe your offer first', 'error'); return; }
        setAiBusy(true);
        try {
            const res = await apiCall('/ai/generate-sequence', 'POST', aiForm);
            const newSteps = (res.steps || []).map((st, idx) => ({
                id: uid(),
                step: idx + 1,
                delay_days: st.delay_days ?? (idx === 0 ? 0 : 3),
                subject: st.subject || `Step ${idx + 1}`,
                body: st.body || ''
            }));
            if (newSteps.length > 0 && seq) {
                await updateSeqSteps(newSteps);
                setAiModal(false);
                showToast(`Generated ${newSteps.length}-step AI sequence`);
            }
        } catch (e) { }
        setAiBusy(false);
    };

    const addAISpintax = async (st) => {
        setAiBusy(true);
        try {
            const res = await apiCall('/ai/spintax', 'POST', { text: st.body });
            if (res.spintaxText) {
                updateStep(st.id, 'body', res.spintaxText);
                showToast('AI spintax variations applied');
            }
        } catch (e) { }
        setAiBusy(false);
    };
    const [previewLead] = useState({ first_name: 'Sarah', last_name: 'Mitchell', company: 'TechVentures', website: 'techventures.io', city: 'San Francisco', industry: 'SaaS', sender_name: 'Alex Foster' });

    const seq = sequences.find(s => s.id === selId);

    const VARS = ['{{first_name}}', '{{last_name}}', '{{company}}', '{{website}}', '{{city}}', '{{industry}}', '{{sender_name}}'];
    const FALLBACKS = { first_name: 'there', company: 'your company', city: 'your area', industry: 'your industry', sender_name: '[REQUIRED]' };

    const preview = (text) => text?.replace(/\{\{(\w+)\}\}/g, (m, k) => previewLead[k] || FALLBACKS[k] || m) || '';

    const spinText = (text) => {
        let out = preview(text);
        const re = /\{([^{}]+)\}/;
        let m;
        while ((m = re.exec(out))) {
            const opts = m[1].split('|');
            out = out.replace(m[0], opts[Math.floor(Math.random() * opts.length)]);
        }
        return out;
    };

    const checkSpam = (subject = '', body = '') => {
        const combined = `${subject} ${body}`.toLowerCase();
        const triggers = ['free', 'guarantee', '100%', 'act now', 'urgent', 'click here', 'risk-free', 'limited time', 'winner', 'congratulations', 'buy now', 'no obligation'];
        const found = triggers.filter(t => combined.includes(t));
        const linkCount = (body.match(/https?:\/\//gi) || []).length;
        const exclamations = (combined.match(/!/g) || []).length;
        const score = Math.max(0, 100 - found.length * 12 - (linkCount > 2 ? 15 : 0) - (exclamations > 2 ? 10 : 0));
        return { found, linkCount, exclamations, score };
    };

    const addStep = () => {
        if (seq.steps.length >= 10) { showToast('Maximum 10 steps per sequence', 'error'); return; }
        const ns = { id: uid(), step: seq.steps.length + 1, delay_days: 3, subject: 'Follow-up {{step}}', body: 'Hi {{first_name}},\n\nFollowing up.\n\n{{sender_name}}' };
        updateSeqSteps([...seq.steps, ns]);
    };

    const updateSeqSteps = async (newSteps) => {
        try {
            await apiCall(`/sequences/${selId}`, 'PATCH', { steps: newSteps.map((s, i) => ({ ...s, step: i + 1 })) });
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
            showToast('Sequence updated');
        } catch (e) { }
    };

    const deleteStep = (sid) => {
        if (seq.steps.length <= 1) { showToast('Minimum 1 step required', 'error'); return; }
        updateSeqSteps(seq.steps.filter(st => st.id !== sid));
    };

    const updateStep = (sid, field, val) => {
        setState(s => ({
            ...s,
            sequences: s.sequences.map(sq => sq.id === selId ? {
                ...sq,
                steps: sq.steps.map(st => st.id === sid ? { ...st, [field]: val } : st)
            } : sq)
        }));
    };

    const addVariant = (sid) => {
        const step = seq.steps.find(s => s.id === sid);
        const variants = step.variants || [];
        if (variants.length >= 5) { showToast('Max 5 variants', 'error'); return; }
        const nv = { id: uid(), subject: step.subject, body: step.body, sends: 0, replies: 0 };
        updateStep(sid, 'variants', [...variants, nv]);
    };

    const removeVariant = (sid, vid) => {
        const step = seq.steps.find(s => s.id === sid);
        updateStep(sid, 'variants', step.variants.filter(v => v.id !== vid));
    };

    const updateVariant = (sid, vid, field, val) => {
        const step = seq.steps.find(s => s.id === sid);
        updateStep(sid, 'variants', step.variants.map(v => v.id === vid ? { ...v, [field]: val } : v));
    };

    const saveStep = async (sid) => {
        const step = seq.steps.find(s => s.id === sid);
        await updateSeqSteps(seq.steps);
        setEditStep(null);
    };

    const createSeq = async () => {
        if (!newSeqName.trim()) { showToast('Name required', 'error'); return; }
        try {
            const res = await apiCall('/sequences', 'POST', {
                name: newSeqName,
                steps: [{ step: 1, delay_days: 0, subject: '{{first_name}}, quick question', body: 'Hi {{first_name}},\n\n{{sender_name}}' }]
            });
            setSelId(res.id);
            setNewSeqModal(false);
            setNewSeqName('');
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
            showToast('Sequence created');
        } catch (e) { }
    };

    const deleteSeq = async (id) => {
        if (sequences.length <= 1) { showToast('Must keep at least one sequence', 'error'); return; }
        try {
            await apiCall(`/sequences/${id}`, 'DELETE');
            if (selId === id) setSelId(sequences.find(sq => sq.id !== id)?.id);
            window.dispatchEvent(new CustomEvent('of-refresh-state'));
            showToast('Sequence deleted');
        } catch (e) { }
    };

    return (
        <Section title="Sequences" sub="Multi-step email sequences with A/B variants and spintax" action={
            <div style={{ display: 'flex', gap: 8 }}>
                <Btn variant="secondary" onClick={() => setAiModal(true)}>AI Generate Sequence</Btn>
                <Btn onClick={() => setNewSeqModal(true)}>+ New Sequence</Btn>
            </div>
        }>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: 20 }}>
                {/* Sequence list */}
                <div>
                    {sequences.map(s => (
                        <div key={s.id} style={{ padding: '12px 14px', borderRadius: 10, border: `1px solid ${selId === s.id ? 'var(--accent)44' : 'var(--border)'}`, background: selId === s.id ? '#00d9ff08' : 'var(--bg2)', cursor: 'pointer', marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} onClick={() => setSelId(s.id)}>
                            <div>
                                <div style={{ color: selId === s.id ? 'var(--accent)' : 'var(--text1)', fontWeight: 600, fontSize: 13 }}>{s.name}</div>
                                <div style={{ color: 'var(--text2)', fontSize: 11, marginTop: 3 }}>{s.steps.length}/10 steps</div>
                            </div>
                            {selId === s.id && <button onClick={e => { e.stopPropagation(); deleteSeq(s.id) }} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', fontSize: 16 }}>×</button>}
                        </div>
                    ))}
                </div>

                {/* Sequence editor */}
                {seq && (
                    <div>
                        <Card style={{ marginBottom: 12 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                                <div style={{ fontWeight: 700, color: 'var(--text0)', fontFamily: "var(--font-mono)" }}>{seq.name} — {seq.steps.length} steps</div>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                                    <span style={{ color: 'var(--text2)', fontSize: 11 }}>Variables:</span>
                                    {VARS.map(v => <code key={v} style={{ background: 'var(--bg3)', color: 'var(--accent2)', padding: '2px 7px', borderRadius: 4, fontSize: 10, fontFamily: "var(--font-mono)" }}>{v}</code>)}
                                    <div style={{ marginLeft: 8, display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--accent-soft)', padding: '4px 8px', borderRadius: 6, border: '1px solid var(--accent)22' }}>
                                        <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 800 }}>SPINTAX ACTIVE:</span>
                                        <code style={{ fontSize: 9, color: 'var(--text2)' }}>{"{Hi|Hello|Hey}"}</code>
                                    </div>
                                </div>
                            </div>
                            {/* Step list */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {seq.steps.map((st, i) => {
                                    const isEditing = editStep === st.id;
                                    return (
                                        <div key={st.id}>
                                            <div onClick={() => setEditStep(isEditing ? null : st.id)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: isEditing ? '10px 10px 0 0' : 10, border: `1px solid ${isEditing ? 'var(--accent)44' : 'var(--border)'}`, background: isEditing ? '#00d9ff06' : 'var(--bg1)', cursor: 'pointer' }}>
                                                <div style={{ width: 26, height: 26, borderRadius: '50%', background: i === 0 ? 'var(--accent)' : 'var(--border2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: i === 0 ? 'var(--bg0)' : 'var(--text1)', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{st.step}</div>
                                                <div style={{ flex: 1 }}>
                                                    <div style={{ color: 'var(--text1)', fontSize: 13, fontWeight: 600 }}>{st.subject}</div>
                                                    <div style={{ color: 'var(--text2)', fontSize: 11 }}>Send {st.delay_days === 0 ? 'immediately' : `after ${st.delay_days} days`}</div>
                                                </div>
                                                <button onClick={e => { e.stopPropagation(); deleteStep(st.id) }} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', fontSize: 18, opacity: .6 }}>×</button>
                                            </div>
                                            {isEditing && (
                                                <div style={{ padding: 16, background: 'var(--bg1)', border: '1px solid var(--accent)44', borderTop: 'none', borderRadius: '0 0 10px 10px' }}>
                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 12, marginBottom: 8 }}>
                                                        <Input label="Subject Line" value={st.subject} onChange={e => updateStep(st.id, 'subject', e.target.value)} wrapStyle={{ marginBottom: 0 }} />
                                                        <Input label="Delay (days)" type="number" min={0} value={st.delay_days} onChange={e => updateStep(st.id, 'delay_days', +e.target.value)} wrapStyle={{ marginBottom: 0, width: 110 }} />
                                                    </div>
                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                                        <Textarea label="Email Body" value={st.body} onChange={e => updateStep(st.id, 'body', e.target.value)} style={{ height: 160, fontSize: 12, fontFamily: "var(--font-mono)" }} />
                                                        <div>
                                                            <div style={{ color: 'var(--text1)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: .8, marginBottom: 8 }}>Live Preview</div>
                                                            <div style={{ background: 'var(--bg0)', border: '1px solid var(--border)', borderRadius: 8, padding: 12, height: 160, overflow: 'auto' }}>
                                                                <div style={{ color: 'var(--text2)', fontSize: 11, marginBottom: 4 }}>Subject: <span style={{ color: 'var(--text0)' }}>{preview(st.subject)}</span></div>
                                                                <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '8px 0' }} />
                                                                <pre style={{ color: 'var(--text1)', fontSize: 11, whiteSpace: 'pre-wrap', fontFamily: "'IBM Plex Sans', sans-serif", lineHeight: 1.5 }}>{preview(st.body)}</pre>
                                                            </div>
                                                            <div style={{ color: 'var(--text3)', fontSize: 10, marginTop: 6 }}>Preview with: Sarah Mitchell, TechVentures, SaaS, San Francisco</div>
                                                        </div>
                                                    </div>
                                                    <div style={{ marginTop: 20 }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                                                                <div style={{ fontWeight: 700, color: 'var(--text0)', fontSize: 13 }}>Genetic A/B/Z Variants</div>
                                                                <Toggle checked={st.auto_winner !== false} onChange={v => updateStep(st.id, 'auto_winner', v)} label={`Auto-Winner (${st.winner_min_sends || 100}+ sends)`} />
                                                            </div>
                                                            <Btn size="sm" variant="ghost" onClick={() => addVariant(st.id)}>+ Add Variant</Btn>
                                                        </div>
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                                            {(st.variants || []).map((v, vIdx) => (
                                                                <div key={v.id} style={{ background: 'var(--bg0)', border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>
                                                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                                                                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent2)' }}>VARIANT {vIdx + 1}</div>
                                                                        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                                                                            <div style={{ fontSize: 10, color: 'var(--text3)' }}>
                                                                                Sends: <strong>{v.sends || 0}</strong> ·
                                                                                Replies: <strong style={{ color: 'var(--green)' }}>{v.replies || 0}</strong> ·
                                                                                Rate: <strong style={{ color: 'var(--accent)' }}>{v.sends > 0 ? (v.replies / v.sends * 100).toFixed(1) : 0}%</strong>
                                                                            </div>
                                                                            <button onClick={() => removeVariant(st.id, v.id)} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', fontSize: 14 }}>Remove</button>
                                                                        </div>
                                                                    </div>
                                                                    <Input placeholder="Variant Subject" value={v.subject} onChange={e => updateVariant(st.id, v.id, 'subject', e.target.value)} />
                                                                    <Textarea placeholder="Variant Body" value={v.body} onChange={e => updateVariant(st.id, v.id, 'body', e.target.value)} style={{ height: 100, fontSize: 11 }} />
                                                                </div>
                                                            ))}
                                                            {(!st.variants || st.variants.length === 0) && (
                                                                <div style={{ padding: 20, textAlign: 'center', background: 'var(--bg0)', borderRadius: 10, border: '1px dashed var(--border)', color: 'var(--text3)', fontSize: 12 }}>
                                                                    No variants active. System will use primary subject/body only.
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                                                        <Btn size="sm" onClick={() => saveStep(st.id)}>Save Step & Finalize Variants</Btn>
                                                        <Btn size="sm" variant="secondary" icon={Icons.sparkles(13)} loading={aiBusy} onClick={() => addAISpintax(st)}>AI Spintax</Btn>
                                                        <Btn size="sm" variant="secondary" onClick={() => setPreviewModal(st)}>Preview & Spam Check</Btn>
                                                        <Btn size="sm" variant="ghost" onClick={() => setEditStep(null)}>Cancel</Btn>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                            <div style={{ marginTop: 14 }}>
                                <Btn variant="ghost" onClick={addStep} disabled={seq.steps.length >= 10}>+ Add Step {seq.steps.length >= 10 ? '(max reached)' : ''}</Btn>
                            </div>
                        </Card>
                    </div>
                )}
            </div>

            {previewModal && (() => {
                const spam = checkSpam(previewModal.subject, previewModal.body);
                const renderedSubj = spinText(previewModal.subject);
                const renderedBody = spinText(previewModal.body);
                return (
                    <Modal title={`Live Preview & Spam Audit — Step ${previewModal.step}`} subtitle="Evaluates variables, {spintax}, and deliverability triggers" onClose={() => setPreviewModal(null)} width={660}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, padding: 12, borderRadius: 10, background: 'var(--bg0)', border: '1px solid var(--border)' }}>
                            <div>
                                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)' }}>Deliverability Score: </span>
                                <span style={{ fontSize: 16, fontWeight: 800, color: spam.score >= 85 ? 'var(--green)' : spam.score >= 65 ? 'var(--yellow)' : 'var(--red)' }}>{spam.score}/100</span>
                                {spam.found.length > 0 && <div style={{ fontSize: 12, color: 'var(--red)', marginTop: 4 }}>Spam triggers: {spam.found.join(', ')}</div>}
                                <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>Links: {spam.linkCount} · Exclamations: {spam.exclamations}</div>
                            </div>
                            <Btn size="sm" variant="secondary" icon={Icons.refresh(13)} onClick={() => setSpinSeed(s => s + 1)}>Re-spin ({spinSeed})</Btn>
                        </div>
                        <Card style={{ padding: 18, background: '#fff' }}>
                            <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 4 }}>Subject</div>
                            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text0)', marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>{renderedSubj}</div>
                            <div style={{ fontSize: 13.5, color: 'var(--text1)', whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>{renderedBody}</div>
                        </Card>
                    </Modal>
                );
            })()}

            {aiModal && (
                <Modal title="AI Sequence Generator" subtitle="Uses your configured BYOK AI provider (Settings → AI Copilot)" onClose={() => setAiModal(false)} width={540}>
                    <Textarea label="What are you offering?" value={aiForm.offer} onChange={e => setAiForm(f => ({ ...f, offer: e.target.value }))} placeholder="e.g. We help SaaS companies reduce cloud spend by 30% in 14 days with zero engineering lift." />
                    <Input label="Target ICP" value={aiForm.icp} onChange={e => setAiForm(f => ({ ...f, icp: e.target.value }))} />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 12 }}>
                        <Input label="Tone" value={aiForm.tone} onChange={e => setAiForm(f => ({ ...f, tone: e.target.value }))} />
                        <Input label="Steps" type="number" min={1} max={6} value={aiForm.stepsCount} onChange={e => setAiForm(f => ({ ...f, stepsCount: +e.target.value }))} />
                    </div>
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 10 }}>
                        <Btn variant="ghost" onClick={() => setAiModal(false)}>Cancel</Btn>
                        <Btn loading={aiBusy} onClick={generateAISequence}>Generate & Apply</Btn>
                    </div>
                </Modal>
            )}

            {newSeqModal && (
                <Modal title="New Email Sequence" onClose={() => setNewSeqModal(false)} width={440}>
                    <Input label="Sequence Name" placeholder="e.g. Enterprise 7-Step Q2" value={newSeqName} onChange={e => setNewSeqName(e.target.value)} />
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                        <Btn variant="ghost" onClick={() => setNewSeqModal(false)}>Cancel</Btn>
                        <Btn onClick={createSeq}>Create</Btn>
                    </div>
                </Modal>
            )}
        </Section>
    );
};
