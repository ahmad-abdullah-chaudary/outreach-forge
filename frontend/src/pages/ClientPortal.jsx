import { useState, useEffect } from "react";
import { Card, Stat, Table, Badge, InfoBox } from "../components/UI";
import { BrandLogo, Icons } from "../components/Icons";
import { BASE_URL, fmtNum, fmtPct } from "../utils/constants";

export const ClientPortal = () => {
  const token = window.location.pathname.split("/portal/")[1]?.split("/")[0] || "";
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!token) { setErr("Invalid portal link."); return; }
    fetch(`${BASE_URL}/api/public/portal/${token}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) setErr(d.error || "Portal not found.");
        else setData(d);
      })
      .catch(() => setErr("Unable to reach server."));
  }, [token]);

  const totalSent = (data?.campaigns || []).reduce((s, c) => s + (c.sent || 0), 0);
  const totalReplied = (data?.campaigns || []).reduce((s, c) => s + (c.replied || 0), 0);

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg0)", padding: "36px 24px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
          <BrandLogo size={36} />
          <div>
            <h1 style={{ fontFamily: "var(--font-display)", fontSize: 24, margin: 0, color: "var(--text0)" }}>
              {data?.workspace?.name || "Client Reporting Portal"}
            </h1>
            <div style={{ fontSize: 12.5, color: "var(--text2)" }}>Read-only campaign performance overview</div>
          </div>
        </div>

        {err ? (
          <InfoBox type="error">{err}</InfoBox>
        ) : !data ? (
          <Card style={{ padding: 40, textAlign: "center", color: "var(--text2)" }}>Loading portal...</Card>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 14 }}>
              <Stat label="Total Leads" value={fmtNum(data.leadsCount)} color="var(--accent)" icon={Icons.leads(16)} />
              <Stat label="Emails Sent" value={fmtNum(totalSent)} color="var(--purple)" icon={Icons.mail(16)} />
              <Stat label="Replies" value={fmtNum(totalReplied)} color="var(--green)" icon={Icons.inbox(16)} />
              <Stat label="Reply Rate" value={fmtPct(totalSent > 0 ? totalReplied / totalSent : 0)} color="var(--green)" icon={Icons.trendingUp(16)} />
            </div>

            <Card style={{ padding: 0, overflow: "hidden" }}>
              <Table
                cols={[
                  { label: "Campaign", key: "name", render: (r) => <span style={{ fontWeight: 700 }}>{r.name}</span> },
                  { label: "Status", render: (r) => <Badge status={r.status} /> },
                  { label: "Sent", render: (r) => fmtNum(r.sent) },
                  { label: "Opens", render: (r) => fmtNum(r.opens || 0) },
                  { label: "Replies", render: (r) => <span style={{ color: "var(--green)", fontWeight: 700 }}>{fmtNum(r.replied)}</span> },
                  { label: "Bounced", render: (r) => fmtNum(r.bounced) },
                ]}
                rows={data.campaigns}
                empty="No campaigns in this workspace yet."
              />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};
