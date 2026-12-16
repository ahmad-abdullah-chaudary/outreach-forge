import { useState, useEffect, useCallback, useRef } from "react";
import { Btn, Toast, useConfirm, Modal, Input } from "./components/UI";
import { Icons, BrandLogo } from "./components/Icons";
import { uid, INIT, BASE_URL } from "./utils/constants";

import { Dashboard } from "./pages/Dashboard";
import { Campaigns } from "./pages/Campaigns";
import { Sequences } from "./pages/Sequences";
import { Leads } from "./pages/Leads";
import { Domains } from "./pages/Domains";
import { Inboxes } from "./pages/Inboxes";
import { Warmup } from "./pages/Warmup";
import { Deliverability } from "./pages/Deliverability";
import { ReplyDetection } from "./pages/ReplyDetection";
import { Analytics } from "./pages/Analytics";
import { QueueMonitor } from "./pages/QueueMonitor";
import { Webhooks } from "./pages/Webhooks";
import { Compliance } from "./pages/Compliance";
import { Users } from "./pages/Users";
import { ApiKeys } from "./pages/ApiKeys";
import { Settings } from "./pages/Settings";
import { LoginPage } from "./pages/LoginPage";
import { Unsubscribe } from "./pages/Unsubscribe";
import { Unibox } from "./pages/Unibox";
import { Pipeline } from "./pages/Pipeline";
import { ClientPortal } from "./pages/ClientPortal";
import { About } from "./pages/About";

const NAV_GROUPS = [
  {
    title: "Workspace",
    items: [
      { id: "dashboard", label: "Overview", icon: Icons.dashboard },
      { id: "unibox", label: "Unibox", icon: Icons.inbox },
      { id: "pipeline", label: "CRM Pipeline", icon: Icons.target },
      { id: "campaigns", label: "Campaigns", icon: Icons.campaign },
      { id: "sequences", label: "Sequences", icon: Icons.sequence },
      { id: "leads", label: "Leads", icon: Icons.leads },
      { id: "analytics", label: "Analytics", icon: Icons.chart },
    ],
  },
  {
    title: "Sending Infrastructure",
    items: [
      { id: "domains", label: "Domains", icon: Icons.domain },
      { id: "inboxes", label: "Email Accounts", icon: Icons.mail },
      { id: "warmup", label: "Warmup", icon: Icons.flame },
      { id: "deliverability", label: "Deliverability", icon: Icons.shield },
      { id: "replies", label: "Reply Monitor", icon: Icons.activity },
      { id: "queue", label: "Job Queue", icon: Icons.queue },
    ],
  },
  {
    title: "Administration",
    items: [
      { id: "webhooks", label: "Webhooks", icon: Icons.webhook },
      { id: "compliance", label: "Compliance & DNC", icon: Icons.scale },
      { id: "users", label: "Team", icon: Icons.user },
      { id: "apikeys", label: "API Keys", icon: Icons.key },
      { id: "settings", label: "Settings", icon: Icons.settings },
      { id: "about", label: "About", icon: Icons.info },
    ],
  },
];

export default function App() {
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/unsubscribe")) {
    return <Unsubscribe />;
  }
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/portal/")) {
    return <ClientPortal />;
  }

  const [loggedIn, setLoggedIn] = useState(!!localStorage.getItem("of_token"));
  const [workspaceId, setWorkspaceId] = useState(localStorage.getItem("of_workspace_id") || "default");
  const [wsModal, setWsModal] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [updateInfo, setUpdateInfo] = useState({ currentVersion: "1.0.0", latestVersion: "1.0.0", updateAvailable: false, releaseUrl: "https://github.com/ahmad-abdullah-chaudary/outreach-forge/releases" });

  useEffect(() => {
    fetch(`${BASE_URL}/api/public/update-check`)
      .then((r) => r.json())
      .then((d) => { if (d && d.currentVersion) setUpdateInfo(d); })
      .catch(() => { });
  }, []);
  const [page, setPage] = useState(localStorage.getItem("of_page") || "dashboard");
  const [state, setState] = useState(INIT);
  const [toasts, setToasts] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const searchRef = useRef(null);

  const { confirm, ConfirmUI } = useConfirm();

  const showToast = useCallback((msg, type = "success") => {
    const id = uid();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const apiCall = useCallback(async (endpoint, method = "GET", body = null) => {
    const token = localStorage.getItem("of_token");
    const ws = localStorage.getItem("of_workspace_id") || "default";
    try {
      const res = await fetch(`${BASE_URL}/api${endpoint}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(ws && ws !== "default" ? { "X-Workspace-Id": ws } : {}),
        },
        body: body ? JSON.stringify(body) : null,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "API Error");
      return data;
    } catch (e) {
      showToast(e.message, "error");
      throw e;
    }
  }, [showToast]);

  const fetchState = useCallback(async () => {
    const ws = localStorage.getItem("of_workspace_id") || "default";
    try {
      const res = await fetch(`${BASE_URL}/api/state`, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("of_token")}`,
          ...(ws && ws !== "default" ? { "X-Workspace-Id": ws } : {}),
        },
      });
      const data = await res.json();
      if (res.ok) setState(data);
      else {
        localStorage.removeItem("of_token");
        setLoggedIn(false);
      }
    } catch {
      console.error("Failed to fetch state");
    }
  }, []);

  const clearLogs = async () => {
    const ok = await confirm({
      title: "Clear Audit Log",
      message: "This will permanently delete all activity history. This action cannot be undone.",
      confirmLabel: "Clear Log",
      variant: "danger",
    });
    if (!ok) return;
    try {
      await apiCall("/audit-log/purge", "POST");
      showToast("Audit log cleared");
      fetchState();
    } catch { }
  };

  useEffect(() => {
    if (loggedIn) fetchState();
    window.addEventListener("of-refresh-state", fetchState);
    return () => window.removeEventListener("of-refresh-state", fetchState);
  }, [loggedIn, fetchState]);

  useEffect(() => {
    localStorage.setItem("of_page", page);
  }, [page]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!loggedIn || !state || !state.campaigns) {
    return (
      <>
        {!loggedIn ? (
          <LoginPage
            onLogin={() => setLoggedIn(true)}
            onSetUser={(u) => setState((prev) => ({ ...prev, user: u }))}
          />
        ) : (
          <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg0)", color: "var(--text2)" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
              <div style={{ width: 36, height: 36, border: "3px solid var(--accent)", borderTopColor: "transparent", borderRadius: "50%", animation: "spin .75s linear infinite" }} />
              <span style={{ fontSize: 12, fontWeight: 600, fontFamily: "var(--font-mono)", color: "var(--text2)" }}>
                Loading workspace...
              </span>
            </div>
          </div>
        )}
      </>
    );
  }

  const repliedCount = (state.leads || []).filter((l) => l.status === "replied").length;
  const userInitials = (state.user?.name || "A").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div style={{ display: "flex", height: "100vh", background: "var(--bg0)", overflow: "hidden" }}>
      <Toast toasts={toasts} />
      {ConfirmUI}

      <aside style={{ width: 244, background: "var(--bg1)", borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", flexShrink: 0, zIndex: 10 }}>
        <div style={{ padding: "20px 18px 16px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <BrandLogo size={32} />
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text0)", letterSpacing: "-0.02em", fontFamily: "var(--font-display)", lineHeight: 1.1 }}>
                OutReachForge
              </div>
              <div style={{ fontSize: 11, color: "var(--text2)", fontWeight: 500, marginTop: 1 }}>
                Self-Hosted Outreach
              </div>
            </div>
          </div>
          <div style={{ marginTop: 12, display: "flex", gap: 6, alignItems: "center" }}>
            <select
              value={workspaceId}
              onChange={(e) => {
                const v = e.target.value;
                setWorkspaceId(v);
                localStorage.setItem("of_workspace_id", v);
                fetchState();
              }}
              style={{ flex: 1, fontSize: 12, padding: "6px 8px", borderRadius: 7, border: "1px solid var(--border)", background: "var(--bg0)", color: "var(--text0)", fontWeight: 600 }}
            >
              <option value="default">Main Workspace</option>
              {(state.workspaces || []).map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
            <button
              onClick={() => setWsModal(true)}
              title="New Client Workspace"
              style={{ padding: "5px 9px", borderRadius: 7, border: "1px solid var(--border)", background: "#ffffff", cursor: "pointer", fontSize: 12, fontWeight: 700, color: "var(--text1)" }}
            >
              +
            </button>
            {workspaceId !== "default" && (() => {
              const curWs = (state.workspaces || []).find((w) => w.id === workspaceId);
              if (!curWs?.portalToken) return null;
              return (
                <button
                  onClick={() => {
                    const url = `${window.location.origin}/portal/${curWs.portalToken}`;
                    navigator.clipboard?.writeText(url);
                    showToast("Read-only client portal link copied");
                  }}
                  title="Copy Read-Only Client Portal Link"
                  style={{ padding: "5px 8px", borderRadius: 7, border: "1px solid var(--border)", background: "#ffffff", cursor: "pointer", fontSize: 11, fontWeight: 700, color: "var(--accent)" }}
                >
                  Portal
                </button>
              );
            })()}
          </div>
        </div>

        <nav style={{ flex: 1, overflowY: "auto", padding: "14px 10px 20px" }}>
          {NAV_GROUPS.map((group) => (
            <div key={group.title} style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 5, paddingLeft: 10 }}>
                {group.title}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {group.items.map((it) => {
                  const isActive = page === it.id;
                  return (
                    <div
                      key={it.id}
                      onClick={() => setPage(it.id)}
                      className={`of-nav-item ${isActive ? "active" : ""}`}
                      style={{ color: isActive ? "var(--accent)" : "var(--text1)" }}
                    >
                      {isActive && (
                        <div style={{ position: "absolute", left: 0, top: "22%", bottom: "22%", width: 3, background: "var(--accent)", borderRadius: "0 3px 3px 0" }} />
                      )}
                      <span style={{ display: "inline-flex", color: isActive ? "var(--accent)" : "var(--text2)" }}>{it.icon(16)}</span>
                      <span style={{ flex: 1 }}>{it.label}</span>
                      {it.id === "unibox" && repliedCount > 0 && (
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "1px 6px", borderRadius: 99, background: isActive ? "var(--accent)" : "var(--bg3)", color: isActive ? "#fff" : "var(--text1)" }}>
                          {repliedCount}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div style={{ padding: 14, borderTop: "1px solid var(--border)", background: "var(--bg0)", flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <button
            disabled={!updateInfo.updateAvailable}
            onClick={() => {
              if (updateInfo.updateAvailable && updateInfo.releaseUrl) {
                window.open(updateInfo.releaseUrl, "_blank", "noreferrer");
              }
            }}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              padding: "8px 12px",
              borderRadius: 9,
              border: `1px solid ${updateInfo.updateAvailable ? "var(--accent)" : "var(--border)"}`,
              background: updateInfo.updateAvailable ? "var(--accent)" : "#ffffff",
              color: updateInfo.updateAvailable ? "#ffffff" : "var(--text3)",
              fontSize: 12,
              fontWeight: 700,
              cursor: updateInfo.updateAvailable ? "pointer" : "not-allowed",
              opacity: updateInfo.updateAvailable ? 1 : 0.72,
              transition: "all 0.15s",
            }}
            title={updateInfo.updateAvailable ? `New release v${updateInfo.latestVersion} available` : `Up to date (v${updateInfo.currentVersion})`}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              {Icons.download(14)}
              <span>{updateInfo.updateAvailable ? `Update to v${updateInfo.latestVersion}` : "Update"}</span>
            </span>
            <span style={{ fontSize: 10.5, fontFamily: "var(--font-mono)", opacity: 0.9 }}>
              {updateInfo.updateAvailable ? "NEW" : `v${updateInfo.currentVersion}`}
            </span>
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: "var(--accent-soft)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "var(--accent)", fontSize: 11.5, border: "1px solid #bfdbfe" }}>
              {userInitials}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "var(--text0)", fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {state.user?.name || "Admin"}
              </div>
              <div style={{ fontSize: 10.5, color: "var(--text2)", fontFamily: "var(--font-mono)" }}>
                {state.user?.role || "admin"}
              </div>
            </div>
            <button
              onClick={() => { localStorage.removeItem("of_token"); setLoggedIn(false); }}
              style={{ background: "none", border: "none", color: "var(--text2)", cursor: "pointer", padding: 5, borderRadius: 7, display: "inline-flex" }}
              title="Sign out"
            >
              {Icons.logout(16)}
            </button>
          </div>
        </div>
      </aside>

      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" }}>
        <header style={{ height: 60, borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 32px", background: "var(--bg1)", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flex: 1 }}>
            <div style={{ position: "relative", width: 320, maxWidth: "100%" }}>
              <span style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "var(--text3)", display: "inline-flex" }}>
                {Icons.search(14)}
              </span>
              <input
                ref={searchRef}
                placeholder="Search campaigns, leads, domains... (Ctrl+K)"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="of-input"
                style={{ paddingLeft: 34, paddingTop: 7, paddingBottom: 7, background: "var(--bg0)" }}
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 600, color: "var(--text2)", padding: "4px 10px", borderRadius: 99, background: "var(--bg0)", border: "1px solid var(--border)" }}>
              <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--green)" }} />
              Engine Online
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn variant="secondary" size="sm" icon={Icons.refresh(13)} onClick={fetchState}>
              Sync
            </Btn>
            <div
              onClick={() => setNotifOpen(!notifOpen)}
              style={{ position: "relative", width: 34, height: 34, borderRadius: 9, background: "var(--bg0)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text1)", border: "1px solid var(--border)", cursor: "pointer" }}
              title="Recent activity"
            >
              {Icons.bell(15)}
              {(state.auditLog || []).length > 0 && (
                <div style={{ position: "absolute", top: 7, right: 7, width: 6, height: 6, background: "var(--accent)", borderRadius: "50%" }} />
              )}
              {notifOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{ position: "absolute", top: 42, right: 0, width: 310, background: "#ffffff", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "var(--shadow-lg)", padding: 14, zIndex: 100 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--text0)", fontFamily: "var(--font-display)" }}>Recent Events</div>
                    <button onClick={() => setNotifOpen(false)} style={{ background: "none", border: "none", color: "var(--text2)", cursor: "pointer", fontSize: 17 }}>×</button>
                  </div>
                  {(state.auditLog || []).slice(0, 6).map((n) => (
                    <div key={n.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 12, color: "var(--text0)", fontWeight: 600 }}>{n.event}</div>
                      <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>{n.lead || n.domain || n.result} · {new Date(n.ts).toLocaleTimeString()}</div>
                    </div>
                  ))}
                  {(state.auditLog || []).length === 0 && (
                    <div style={{ padding: "14px 0", fontSize: 12, color: "var(--text2)", textAlign: "center" }}>No recent events</div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <main style={{ flex: 1, overflowY: "auto", padding: "28px 36px", scrollBehavior: "smooth" }}>
          <div style={{ maxWidth: 1280, margin: "0 auto" }}>
            {page === "dashboard" && <Dashboard state={state} setState={setState} showToast={showToast} clearLogs={clearLogs} apiCall={apiCall} onNavigate={setPage} />}
            {page === "unibox" && <Unibox state={state} showToast={showToast} apiCall={apiCall} />}
            {page === "pipeline" && <Pipeline state={state} showToast={showToast} apiCall={apiCall} onNavigate={setPage} />}
            {page === "campaigns" && <Campaigns state={state} setState={setState} showToast={showToast} apiCall={apiCall} searchTerm={searchTerm} confirm={confirm} />}
            {page === "leads" && <Leads state={state} setState={setState} showToast={showToast} apiCall={apiCall} searchTerm={searchTerm} confirm={confirm} />}
            {page === "sequences" && <Sequences state={state} setState={setState} showToast={showToast} apiCall={apiCall} confirm={confirm} />}
            {page === "domains" && <Domains state={state} setState={setState} showToast={showToast} apiCall={apiCall} searchTerm={searchTerm} confirm={confirm} />}
            {page === "inboxes" && <Inboxes state={state} setState={setState} showToast={showToast} apiCall={apiCall} searchTerm={searchTerm} confirm={confirm} />}
            {page === "warmup" && <Warmup state={state} setState={setState} showToast={showToast} apiCall={apiCall} />}
            {page === "deliverability" && <Deliverability state={state} setState={setState} showToast={showToast} confirm={confirm} apiCall={apiCall} />}
            {page === "queue" && <QueueMonitor state={state} showToast={showToast} confirm={confirm} apiCall={apiCall} />}
            {page === "analytics" && <Analytics state={state} />}
            {page === "replies" && <ReplyDetection state={state} setState={setState} showToast={showToast} apiCall={apiCall} confirm={confirm} />}
            {page === "webhooks" && <Webhooks state={state} setState={setState} showToast={showToast} apiCall={apiCall} confirm={confirm} />}
            {page === "compliance" && <Compliance state={state} setState={setState} showToast={showToast} confirm={confirm} apiCall={apiCall} clearLogs={clearLogs} />}
            {page === "users" && <Users state={state} setState={setState} showToast={showToast} apiCall={apiCall} confirm={confirm} />}
            {page === "apikeys" && <ApiKeys state={state} setState={setState} showToast={showToast} apiCall={apiCall} confirm={confirm} />}
            {page === "settings" && <Settings state={state} setState={setState} showToast={showToast} apiCall={apiCall} />}
            {page === "about" && <About showToast={showToast} />}
          </div>
        </main>
      </div>
      {wsModal && (
        <Modal title="New Client Workspace" subtitle="Isolate domains, inboxes, leads, campaigns, and webhooks" onClose={() => setWsModal(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Input label="Workspace / Client Name" placeholder="e.g. Acme SaaS" value={newWsName} onChange={(e) => setNewWsName(e.target.value)} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Btn variant="secondary" onClick={() => setWsModal(false)}>Cancel</Btn>
              <Btn
                onClick={async () => {
                  if (!newWsName.trim()) { showToast("Name required", "error"); return; }
                  try {
                    const ws = await apiCall("/workspaces", "POST", { name: newWsName.trim() });
                    setWorkspaceId(ws.id);
                    localStorage.setItem("of_workspace_id", ws.id);
                    setNewWsName("");
                    setWsModal(false);
                    showToast(`Switched to ${ws.name}`);
                    fetchState();
                  } catch { }
                }}
              >
                Create Workspace
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
