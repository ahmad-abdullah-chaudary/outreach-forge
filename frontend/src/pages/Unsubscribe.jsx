import { useState, useEffect } from "react";
import { Btn, Card, InfoBox } from "../components/UI";
import { Icons, BrandLogo } from "../components/Icons";
import { BASE_URL } from "../utils/constants";

export const Unsubscribe = () => {
  const leadId = window.location.pathname.split("/unsubscribe/")[1]?.split("/")[0] || "";
  const [info, setInfo] = useState(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!leadId) {
      setError("Invalid unsubscribe link.");
      return;
    }
    fetch(`${BASE_URL}/api/public/unsubscribe/${leadId}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) setError(d.error || "Link expired or invalid.");
        else {
          setInfo(d);
          if (d.unsubscribed) setDone(true);
        }
      })
      .catch(() => setError("Unable to reach server."));
  }, [leadId]);

  const confirmUnsub = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/public/unsubscribe/${leadId}`, { method: "POST" });
      if (res.ok) setDone(true);
      else {
        const d = await res.json();
        setError(d.error || "Failed to unsubscribe.");
      }
    } catch {
      setError("Network error. Please try again.");
    }
    setLoading(false);
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg0)", padding: 24 }}>
      <Card style={{ width: 460, maxWidth: "100%", padding: 36, textAlign: "center" }}>
        <div style={{ marginBottom: 14, display: "inline-flex" }}><BrandLogo size={38} /></div>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: 26, color: "var(--text0)", marginBottom: 8 }}>
          Email Preferences
        </h1>
        {error ? (
          <InfoBox type="error">{error}</InfoBox>
        ) : done ? (
          <InfoBox type="success">
            <strong>You are unsubscribed.</strong> {info?.email ? `(${info.email}) ` : ""}You will no longer receive follow-up emails from this sender.
          </InfoBox>
        ) : (
          <>
            <p style={{ color: "var(--text2)", fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
              Confirm below to opt out {info?.email ? <strong>{info.email}</strong> : "your address"} from all future outreach sequences.
            </p>
            <Btn variant="danger" loading={loading} onClick={confirmUnsub} style={{ width: "100%" }}>
              Confirm Unsubscribe
            </Btn>
          </>
        )}
      </Card>
    </div>
  );
};
