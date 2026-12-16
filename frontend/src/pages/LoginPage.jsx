import { useState, useEffect } from "react";
import { Btn, Card, Input, InfoBox } from "../components/UI";
import { BrandLogo } from "../components/Icons";
import { BASE_URL } from "../utils/constants";

export const LoginPage = ({ onLogin, onSetUser }) => {
  const [needsSetup, setNeedsSetup] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", confirmPassword: "" });
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`${BASE_URL}/api/auth/setup-status`)
      .then((r) => r.json())
      .then((d) => { if (d?.needsSetup) setNeedsSetup(true); })
      .catch(() => { });
  }, []);

  const submit = async (e) => {
    e?.preventDefault();
    if (needsSetup) {
      if (!form.name.trim() || !form.email.trim() || form.password.length < 8) {
        setErr("Name, email, and a password of at least 8 characters are required.");
        return;
      }
      if (form.password !== form.confirmPassword) {
        setErr("Passwords do not match.");
        return;
      }
    } else if (!form.email || !form.password) {
      setErr("Email and password are required.");
      return;
    }

    setLoading(true);
    setErr("");
    try {
      const endpoint = needsSetup ? "/api/auth/setup" : "/api/auth/login";
      const payload = needsSetup
        ? { name: form.name, email: form.email, password: form.password }
        : { email: form.email, password: form.password };

      const res = await fetch(`${BASE_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem("of_token", data.token);
        onSetUser(data.user);
        onLogin();
      } else {
        setErr(data.error || "Authentication failed");
      }
    } catch {
      setErr("Unable to reach API server.");
    }
    setLoading(false);
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg0)", padding: 24 }}>
      <Card style={{ width: 420, maxWidth: "100%", padding: 36 }}>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div style={{ display: "inline-flex", marginBottom: 14 }}>
            <BrandLogo size={46} />
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 700, color: "var(--text0)", marginBottom: 6, fontFamily: "var(--font-display)" }}>
            OutReachForge
          </h1>
          <p style={{ color: "var(--text2)", fontSize: 13.5 }}>
            {needsSetup ? "First-time setup: create your organization Admin account" : "Sign in to your local outreach workspace"}
          </p>
        </div>

        {err && <InfoBox type="error">{err}</InfoBox>}

        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {needsSetup && (
            <Input
              label="Full Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Alex Morgan"
            />
          )}
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="admin@yourcompany.com"
          />
          <Input
            label="Password"
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder={needsSetup ? "Minimum 8 characters" : "••••••••••••"}
          />
          {needsSetup && (
            <Input
              label="Confirm Password"
              type="password"
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              placeholder="Re-enter password"
            />
          )}
          <Btn type="submit" loading={loading} style={{ width: "100%", marginTop: 8, padding: "11px 16px" }}>
            {needsSetup ? "Create Admin & Launch" : "Sign In"}
          </Btn>
        </form>
      </Card>
    </div>
  );
};
