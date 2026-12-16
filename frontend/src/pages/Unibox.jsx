import { useState, useEffect, useCallback, useRef } from "react";
import { Badge, Btn, Card, Section, Input, Select, Textarea, Modal } from "../components/UI";
import { Icons } from "../components/Icons";

const FOLDERS = [
  { id: "replied", label: "All Replies", icon: Icons.inbox(15) },
  { id: "unread", label: "Unread", icon: Icons.dot(8) },
  { id: "interested", label: "Interested", icon: Icons.sparkles(15) },
  { id: "meeting_booked", label: "Meeting Booked", icon: Icons.calendar(15) },
  { id: "won", label: "Won", icon: Icons.award(15) },
  { id: "ooo", label: "Out of Office", icon: Icons.plane(15) },
  { id: "not_interested", label: "Not Interested", icon: Icons.minus(15) },
  { id: "opt_out", label: "Opt-Out", icon: Icons.ban(15) },
  { id: "snoozed", label: "Snoozed", icon: Icons.calendar(15) },
  { id: "all", label: "All Activity", icon: Icons.folder(15) },
];

const STATUS_ACTIONS = [
  { id: "interested", label: "Interested" },
  { id: "meeting_booked", label: "Meeting Booked" },
  { id: "won", label: "Won" },
  { id: "not_interested", label: "Not Interested" },
  { id: "opt_out", label: "Opt-Out" },
];

export const Unibox = ({ state, showToast, apiCall }) => {
  const [filter, setFilter] = useState("replied");
  const [campaignId, setCampaignId] = useState("");
  const [q, setQ] = useState("");
  const [threads, setThreads] = useState([]);
  const [loadingThreads, setLoadingThreads] = useState(false);

  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const [activeThread, setActiveThread] = useState(null);
  const [loadingThread, setLoadingThread] = useState(false);

  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyInboxId, setReplyInboxId] = useState("");
  const [replyCc, setReplyCc] = useState("");
  const [forwardTo, setForwardTo] = useState("");
  const [showCcFwd, setShowCcFwd] = useState(false);
  const composerRef = useRef(null);
  const [sending, setSending] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [tplModal, setTplModal] = useState(false);
  const [newTpl, setNewTpl] = useState({ name: "", body: "" });
  const [selectedIds, setSelectedIds] = useState([]);
  const [aiQueueOpen, setAiQueueOpen] = useState(false);
  const [aiDrafts, setAiDrafts] = useState([]);

  const loadAiQueue = useCallback(async () => {
    try {
      const res = await apiCall("/ai-queue", "GET");
      setAiDrafts(res.drafts || []);
    } catch { }
  }, [apiCall]);

  useEffect(() => { loadAiQueue(); }, [loadAiQueue]);

  const approveDraft = async (draft) => {
    try {
      await apiCall(`/ai-queue/${draft.id}/approve`, "POST", { subject: draft.subject, body: draft.body });
      showToast(`Sent AI reply to ${draft.lead?.email || "lead"}`);
      loadAiQueue();
      fetchThreads();
    } catch { }
  };

  const rejectDraft = async (id) => {
    try {
      await apiCall(`/ai-queue/${id}/reject`, "POST");
      setAiDrafts((prev) => prev.filter((d) => d.id !== id));
    } catch { }
  };

  const loadTemplates = useCallback(async () => {
    try {
      const data = await apiCall("/unibox/templates", "GET");
      if (Array.isArray(data)) setTemplates(data);
    } catch { }
  }, [apiCall]);

  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  const saveTemplate = async () => {
    if (!newTpl.name.trim() || !newTpl.body.trim()) { showToast("Name and body required", "error"); return; }
    try {
      await apiCall("/unibox/templates", "POST", newTpl);
      showToast("Reply template saved");
      setTplModal(false);
      setNewTpl({ name: "", body: "" });
      loadTemplates();
    } catch { }
  };

  const snoozeLead = async (days) => {
    if (!selectedLeadId) return;
    const until = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    try {
      await apiCall(`/unibox/leads/${selectedLeadId}/snooze`, "PATCH", { snoozed_until: until });
      showToast(days > 0 ? `Snoozed for ${days} day(s)` : "Snooze cleared");
      fetchThreads();
    } catch { }
  };

  const bulkSetStatus = async (category) => {
    if (selectedIds.length === 0) return;
    try {
      await apiCall("/unibox/bulk-status", "POST", {
        leadIds: selectedIds,
        category,
        suppressed: category === "opt_out" || category === "not_interested",
      });
      showToast(`Updated ${selectedIds.length} conversation(s)`);
      setSelectedIds([]);
      fetchThreads();
    } catch { }
  };

  const draftWithAi = async () => {
    if (!selectedLeadId) return;
    setDraftingAi(true);
    try {
      const res = await apiCall("/ai/draft-reply", "POST", { leadId: selectedLeadId });
      if (res.draft) {
        setReplyBody(res.draft);
        showToast("AI draft generated");
      }
    } catch { }
    setDraftingAi(false);
  };

  const fetchThreads = useCallback(async () => {
    setLoadingThreads(true);
    try {
      const params = new URLSearchParams({ filter });
      if (campaignId) params.set("campaignId", campaignId);
      if (q.trim()) params.set("q", q.trim());
      const res = await apiCall(`/unibox/threads?${params.toString()}`, "GET");
      setThreads(res.threads || []);
    } catch { }
    setLoadingThreads(false);
  }, [filter, campaignId, q, apiCall]);

  useEffect(() => {
    fetchThreads();
  }, [fetchThreads]);

  const openThread = async (leadId) => {
    setSelectedLeadId(leadId);
    setLoadingThread(true);
    try {
      const res = await apiCall(`/unibox/threads/${leadId}`, "GET");
      setActiveThread(res);
      const msgs = res.messages || [];
      const last = msgs[msgs.length - 1];
      const baseSubj = last?.subject || "Following up";
      setReplySubject(baseSubj.toLowerCase().startsWith("re:") ? baseSubj : `Re: ${baseSubj}`);
      const lastInbox = [...msgs].reverse().find((m) => m.inboxId)?.inboxId || state.inboxes.find((i) => i.status === "active")?.id || "";
      setReplyInboxId(lastInbox);
      setThreads((prev) => prev.map((t) => (t.lead.id === leadId ? { ...t, unreadCount: 0 } : t)));
    } catch { }
    setLoadingThread(false);
  };

  const sendReply = async () => {
    if (!selectedLeadId || !replyBody.trim()) {
      showToast("Write a reply message first", "error");
      return;
    }
    setSending(true);
    try {
      const res = await apiCall("/unibox/reply", "POST", {
        leadId: selectedLeadId,
        inboxId: replyInboxId || undefined,
        subject: replySubject,
        body: replyBody,
        ...(replyCc.trim() ? { cc: replyCc.trim() } : {}),
        ...(forwardTo.trim() ? { forwardTo: forwardTo.trim() } : {}),
      });
      setActiveThread((prev) => (prev ? { ...prev, messages: [...(prev.messages || []), res.message] } : prev));
      setReplyBody("");
      setReplyCc("");
      setForwardTo("");
      showToast(forwardTo.trim() ? `Forwarded to ${forwardTo.trim()}` : "Reply sent");
      fetchThreads();
    } catch { }
    setSending(false);
  };

  const updateLeadStatus = async (category) => {
    if (!selectedLeadId) return;
    const suppress = category === "opt_out" || category === "not_interested";
    try {
      const res = await apiCall(`/unibox/leads/${selectedLeadId}/status`, "PATCH", {
        category,
        suppressed: suppress,
      });
      setActiveThread((prev) => (prev ? { ...prev, lead: { ...prev.lead, ...res.lead } } : prev));
      showToast(`Lead marked as ${category.replace("_", " ")}`);
      fetchThreads();
    } catch { }
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "j" || e.key === "J") {
        const idx = threads.findIndex((t) => t.lead.id === selectedLeadId);
        const next = threads[idx + 1] || threads[0];
        if (next) openThread(next.lead.id);
      } else if (e.key === "k" || e.key === "K") {
        const idx = threads.findIndex((t) => t.lead.id === selectedLeadId);
        const prev = threads[idx > 0 ? idx - 1 : 0];
        if (prev) openThread(prev.lead.id);
      } else if ((e.key === "r" || e.key === "R") && selectedLeadId) {
        e.preventDefault();
        composerRef.current?.focus();
      } else if (e.key === "1" && selectedLeadId) {
        updateLeadStatus("interested");
      } else if (e.key === "2" && selectedLeadId) {
        updateLeadStatus("meeting_booked");
      } else if (e.key === "3" && selectedLeadId) {
        updateLeadStatus("not_interested");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [threads, selectedLeadId]);

  return (
    <Section
      title="Unibox"
      sub="Unified master inbox for every prospect reply across all sending accounts"
      action={
        <div style={{ display: "flex", gap: 8 }}>
          <Btn variant={aiDrafts.length > 0 ? "primary" : "secondary"} size="sm" icon={Icons.sparkles(14)} onClick={() => { loadAiQueue(); setAiQueueOpen(true); }}>
            AI SDR Queue ({aiDrafts.length})
          </Btn>
          <Btn variant="secondary" size="sm" onClick={fetchThreads} loading={loadingThreads}>
            Refresh Inbox
          </Btn>
        </div>
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "210px 320px 1fr", gap: 16, height: "calc(100vh - 210px)", minHeight: 540 }}>
        {/* Pane 1: Folders & Campaign Filter */}
        <Card style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: 0.9, paddingLeft: 6 }}>
            Views
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {FOLDERS.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "8px 10px",
                    borderRadius: 9,
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                    fontSize: 13,
                    fontWeight: active ? 600 : 500,
                    background: active ? "var(--accent-soft)" : "transparent",
                    color: active ? "var(--accent)" : "var(--text1)",
                  }}
                >
                  <span>{f.icon}</span>
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>

          <div style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />
          <Select
            label="Campaign"
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
            options={[
              { value: "", label: "All Campaigns" },
              ...(state.campaigns || []).map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </Card>

        {/* Pane 2: Thread List */}
        <Card style={{ padding: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
            <Input
              placeholder="Search lead, company, subject..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              wrapStyle={{ marginBottom: 0 }}
            />
            {selectedIds.length > 0 && (
              <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--accent)" }}>{selectedIds.length} selected</span>
                <Btn size="sm" variant="secondary" onClick={() => bulkSetStatus("interested")}>Interested</Btn>
                <Btn size="sm" variant="danger" onClick={() => bulkSetStatus("opt_out")}>Opt-Out</Btn>
                <Btn size="sm" variant="ghost" onClick={() => setSelectedIds([])}>Clear</Btn>
              </div>
            )}
          </div>
          <div style={{ flex: 1, overflowY: "auto" }}>
            {threads.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", color: "var(--text2)", fontSize: 13 }}>
                {loadingThreads ? "Loading conversations..." : "No conversations in this view yet."}
              </div>
            ) : (
              threads.map((t) => {
                const isSel = selectedLeadId === t.lead.id;
                return (
                  <div
                    key={t.lead.id}
                    onClick={() => openThread(t.lead.id)}
                    style={{
                      padding: "13px 15px",
                      borderBottom: "1px solid var(--border)",
                      cursor: "pointer",
                      background: isSel ? "var(--accent-soft)" : t.unreadCount > 0 ? "#f8fafc" : "#ffffff",
                      transition: "background 0.15s",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(t.lead.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, t.lead.id] : prev.filter((id) => id !== t.lead.id)
                            );
                          }}
                        />
                        {t.unreadCount > 0 && <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--accent)", flexShrink: 0 }} />}
                        <span style={{ fontWeight: 700, fontSize: 13.5, color: "var(--text0)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {t.lead.first_name} {t.lead.last_name || ""}
                        </span>
                      </div>
                      {t.lead.category && <Badge status={t.lead.category} label={t.lead.category.replace("_", " ")} />}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text2)", marginBottom: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.lead.email} {t.lead.company ? `· ${t.lead.company}` : ""}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.lastMessage?.subject || t.campaignName}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Pane 3: Conversation Thread & Composer */}
        <Card style={{ padding: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          {!activeThread ? (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "var(--text2)", padding: 40, textAlign: "center" }}>
              <div style={{ marginBottom: 12, color: "var(--text3)", display: "inline-flex" }}>{Icons.inbox(36)}</div>
              <div style={{ fontFamily: "var(--font-display)", fontSize: 20, color: "var(--text0)", fontWeight: 700, marginBottom: 6 }}>
                Select a Conversation
              </div>
              <div style={{ fontSize: 13.5, maxWidth: 360 }}>
                Read full email threads, tag lead intent, and reply directly from the matched sending inbox.
              </div>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div style={{ padding: "16px 22px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", background: "var(--bg0)" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <h3 style={{ fontFamily: "var(--font-display)", fontSize: 19, fontWeight: 700, color: "var(--text0)", margin: 0 }}>
                      {activeThread.lead.first_name} {activeThread.lead.last_name || ""}
                    </h3>
                    {activeThread.lead.category && <Badge status={activeThread.lead.category} label={activeThread.lead.category.replace("_", " ")} />}
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text2)", marginTop: 3 }}>
                    {activeThread.lead.email} {activeThread.lead.company ? `· ${activeThread.lead.company}` : ""} {activeThread.lead.campaign?.name ? `· Campaign: ${activeThread.lead.campaign.name}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {STATUS_ACTIONS.map((sa) => (
                    <Btn
                      key={sa.id}
                      size="sm"
                      variant={activeThread.lead.category === sa.id ? "primary" : "secondary"}
                      onClick={() => updateLeadStatus(sa.id)}
                    >
                      {sa.label}
                    </Btn>
                  ))}
                  <Select
                    value=""
                    onChange={(e) => { if (e.target.value !== "") snoozeLead(Number(e.target.value)); }}
                    style={{ width: 115, marginBottom: 0, fontSize: 12, padding: "5px 8px" }}
                    options={[
                      { value: "", label: "Snooze..." },
                      { value: "1", label: "Snooze 1d" },
                      { value: "3", label: "Snooze 3d" },
                      { value: "7", label: "Snooze 7d" },
                      { value: "0", label: "Clear Snooze" },
                    ]}
                  />
                </div>
              </div>

              {/* Message History */}
              <div style={{ flex: 1, overflowY: "auto", padding: 20, display: "flex", flexDirection: "column", gap: 14, background: "var(--bg0)" }}>
                {loadingThread ? (
                  <div style={{ color: "var(--text2)", fontSize: 13 }}>Loading messages...</div>
                ) : (activeThread.messages || []).length === 0 ? (
                  <div style={{ color: "var(--text2)", fontSize: 13 }}>No persisted messages for this lead yet.</div>
                ) : (
                  (activeThread.messages || []).map((m) => {
                    const isOut = m.direction === "outbound";
                    return (
                      <div
                        key={m.id}
                        style={{
                          alignSelf: isOut ? "flex-end" : "flex-start",
                          maxWidth: "82%",
                          background: isOut ? "#eff6ff" : "#ffffff",
                          border: `1px solid ${isOut ? "#bfdbfe" : "var(--border)"}`,
                          borderRadius: 14,
                          padding: "14px 18px",
                          boxShadow: "var(--shadow-sm)",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, marginBottom: 6, fontSize: 11.5, color: "var(--text2)" }}>
                          <span style={{ fontWeight: 600, color: "var(--text1)" }}>
                            {isOut ? `You (${m.fromEmail})` : m.fromEmail}
                          </span>
                          <span>{new Date(m.createdAt).toLocaleString()}</span>
                        </div>
                        <div style={{ fontWeight: 600, fontSize: 13, color: "var(--text0)", marginBottom: 8 }}>
                          {m.subject}
                        </div>
                        <div style={{ fontSize: 13.5, color: "var(--text1)", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                          {m.bodyText}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Reply Composer */}
              <div style={{ padding: 16, borderTop: "1px solid var(--border)", background: "#ffffff" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 220px auto", gap: 10, marginBottom: 8, alignItems: "center" }}>
                  <Input
                    value={replySubject}
                    onChange={(e) => setReplySubject(e.target.value)}
                    placeholder="Subject"
                    wrapStyle={{ marginBottom: 0 }}
                  />
                  <Select
                    value={replyInboxId}
                    onChange={(e) => setReplyInboxId(e.target.value)}
                    style={{ marginBottom: 0 }}
                    options={[
                      { value: "", label: "Auto-select inbox" },
                      ...(state.inboxes || []).filter((i) => i.status === "active").map((i) => ({ value: i.id, label: i.email })),
                    ]}
                  />
                  <Btn size="sm" variant="ghost" onClick={() => setShowCcFwd((v) => !v)}>
                    {showCcFwd ? "Hide CC/Fwd" : "CC / Fwd"}
                  </Btn>
                </div>
                {showCcFwd && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 8 }}>
                    <Input value={replyCc} onChange={(e) => setReplyCc(e.target.value)} placeholder="CC (comma-separated emails)" wrapStyle={{ marginBottom: 0 }} />
                    <Input value={forwardTo} onChange={(e) => setForwardTo(e.target.value)} placeholder="Forward To (overrides recipient)" wrapStyle={{ marginBottom: 0 }} />
                  </div>
                )}
                <textarea
                  ref={composerRef}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write your reply... (Shortcuts: J/K navigate, R reply, 1/2/3 tag)"
                  style={{ width: "100%", minHeight: 84, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", fontSize: 13.5, fontFamily: "var(--font-sans)", outline: "none", resize: "vertical" }}
                />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10, gap: 8, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <Btn variant="secondary" size="sm" icon={Icons.sparkles(14)} loading={draftingAi} onClick={draftWithAi}>
                      AI Draft Reply
                    </Btn>
                    <Select
                      value=""
                      onChange={(e) => {
                        const tpl = templates.find((t) => t.id === e.target.value);
                        if (tpl) setReplyBody(tpl.body);
                      }}
                      style={{ width: 170, marginBottom: 0, fontSize: 12, padding: "5px 8px" }}
                      options={[
                        { value: "", label: "Insert Template..." },
                        ...templates.map((t) => ({ value: t.id, label: t.name })),
                      ]}
                    />
                    <Btn variant="ghost" size="sm" onClick={() => { setNewTpl({ name: "", body: replyBody }); setTplModal(true); }}>
                      Save Template
                    </Btn>
                  </div>
                  <Btn onClick={sendReply} loading={sending}>
                    Send Reply
                  </Btn>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>
      {tplModal && (
        <Modal title="Save Reply Template" subtitle="Reuse canned responses across Unibox threads" onClose={() => setTplModal(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Input label="Template Name" placeholder="e.g. Calendar Link Follow-up" value={newTpl.name} onChange={(e) => setNewTpl({ ...newTpl, name: e.target.value })} />
            <Textarea label="Template Body" rows={5} value={newTpl.body} onChange={(e) => setNewTpl({ ...newTpl, body: e.target.value })} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Btn variant="secondary" onClick={() => setTplModal(false)}>Cancel</Btn>
              <Btn onClick={saveTemplate}>Save Template</Btn>
            </div>
          </div>
        </Modal>
      )}
      {aiQueueOpen && (
        <Modal title="AI Autopilot SDR Queue" subtitle="Review, edit, and approve AI-generated replies for interested & question threads" onClose={() => setAiQueueOpen(false)} width={680}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxHeight: 480, overflowY: "auto" }}>
            {aiDrafts.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", color: "var(--text2)", fontSize: 13 }}>
                No pending AI drafts right now. New drafts are queued automatically when prospects reply with interest or questions.
              </div>
            ) : (
              aiDrafts.map((d) => (
                <Card key={d.id} style={{ padding: 14, background: "var(--bg0)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <div>
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: "var(--text0)" }}>
                        {d.lead ? `${d.lead.first_name} ${d.lead.last_name || ""} (${d.lead.email})` : d.leadId}
                      </span>
                      <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: "var(--accent)", textTransform: "uppercase" }}>
                        {d.intent} · {Math.round((d.confidence || 0.85) * 100)}%
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Btn size="sm" variant="danger" onClick={() => rejectDraft(d.id)}>Reject</Btn>
                      <Btn size="sm" onClick={() => approveDraft(d)}>Approve & Send</Btn>
                    </div>
                  </div>
                  <Input
                    value={d.subject}
                    onChange={(e) => setAiDrafts((prev) => prev.map((x) => (x.id === d.id ? { ...x, subject: e.target.value } : x)))}
                    wrapStyle={{ marginBottom: 8 }}
                  />
                  <Textarea
                    rows={3}
                    value={d.body}
                    onChange={(e) => setAiDrafts((prev) => prev.map((x) => (x.id === d.id ? { ...x, body: e.target.value } : x)))}
                    style={{ marginBottom: 0 }}
                  />
                </Card>
              ))
            )}
          </div>
        </Modal>
      )}
    </Section>
  );
};
