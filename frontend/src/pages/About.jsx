import { useState } from "react";
import { Card, Section, Btn, Chip } from "../components/UI";
import { BrandLogo, Icons } from "../components/Icons";

const SUPPORT_CHANNELS = [
  {
    id: "binance",
    title: "Binance Pay / UID",
    network: "Binance Internal Transfer",
    value: "573493421",
    qr: "/qr/binance-qr.jpg",
    badge: "Zero Fee",
    color: "#d97706",
  },
  {
    id: "btc",
    title: "Bitcoin (BTC)",
    network: "Bitcoin Mainnet",
    value: "1C7w4x5mbkxYedKQVQJboFrbPGtdSJHY7i",
    qr: "/qr/btc-qr.png",
    badge: "BTC",
    color: "#ea580c",
  },
  {
    id: "usdt",
    title: "USDT (BEP-20)",
    network: "BNB Smart Chain (BEP-20)",
    value: "0xf756ffee4a07e8e52f002920f3dc472af859e4a1",
    qr: "/qr/usdt-bep20-qr.png",
    badge: "BEP-20",
    color: "#059669",
  },
];

export const About = ({ showToast }) => {
  const [copiedId, setCopiedId] = useState(null);

  const copyText = (text, label, id) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    showToast(`${label} copied to clipboard`);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
  };

  return (
    <Section
      title="About OutReachForge"
      sub="Self-hosted cold email infrastructure, developer profile, and community support"
    >
      {/* Hero Brand Card */}
      <Card style={{ padding: 28, background: "linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <BrandLogo size={54} />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <h2 style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 800, color: "var(--text0)", margin: 0 }}>
                  OutReachForge
                </h2>
                <Chip color="var(--accent)">v1.0.0</Chip>
              </div>
              <p style={{ color: "var(--text2)", fontSize: 13.5, margin: "6px 0 0", maxWidth: 640, lineHeight: 1.55 }}>
                A free, self-hosted, privacy-first cold email &amp; deliverability engine built to replace expensive per-seat SaaS platforms with full local ownership.
              </p>
            </div>
          </div>
          <a
            href="https://github.com/ahmad-abdullah-chaudary/outreach-forge"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "none" }}
          >
            <Btn variant="secondary" icon={Icons.external(14)}>
              View on GitHub
            </Btn>
          </a>
        </div>
      </Card>

      {/* About Developer */}
      <Card style={{ padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 20, marginBottom: 22 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--accent)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>
              Architect &amp; Lead Developer
            </div>
            <h3 style={{ fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 800, color: "var(--text0)", margin: 0 }}>
              Ahmad Abdullah Chaudary
            </h3>
            <p style={{ color: "var(--text2)", fontSize: 13.5, marginTop: 8, maxWidth: 700, lineHeight: 1.65 }}>
              Software engineer and founder at <strong>Chaudary Global</strong>, focused on building high-throughput automation systems, self-hosted developer tools, and AI-powered outreach infrastructure without vendor lock-in.
            </p>
          </div>
          <a
            href="https://chaudaryglobal.com"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "none" }}
          >
            <Btn icon={Icons.external(14)}>Visit Chaudary Global</Btn>
          </a>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
          {[
            { id: "dev_email", label: "Developer Email", value: "ahmadabdullahchaudary@gmail.com", href: "mailto:ahmadabdullahchaudary@gmail.com" },
            { id: "org_web", label: "Organization", value: "chaudaryglobal.com", copyVal: "https://chaudaryglobal.com", href: "https://chaudaryglobal.com" },
            { id: "org_email", label: "Organization Email", value: "info@chaudaryglobal.com", href: "mailto:info@chaudaryglobal.com" },
            { id: "github", label: "GitHub", value: "github.com/ahmad-abdullah-chaudary", copyVal: "https://github.com/ahmad-abdullah-chaudary", href: "https://github.com/ahmad-abdullah-chaudary" },
            { id: "linkedin", label: "LinkedIn", value: "linkedin.com/in/ahmad-abdullah-chaudary", copyVal: "https://www.linkedin.com/in/ahmad-abdullah-chaudary", href: "https://www.linkedin.com/in/ahmad-abdullah-chaudary" },
          ].map((item) => (
            <div
              key={item.id}
              style={{
                padding: "12px 14px",
                borderRadius: 10,
                border: "1px solid var(--border)",
                background: "var(--bg0)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: 0.5 }}>
                  {item.label}
                </div>
                <a
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "block",
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--accent)",
                    textDecoration: "none",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    marginTop: 2,
                  }}
                >
                  {item.value}
                </a>
              </div>
              <button
                onClick={() => copyText(item.copyVal || item.value, item.label, item.id)}
                title={`Copy ${item.label}`}
                style={{
                  border: "1px solid var(--border)",
                  background: "#ffffff",
                  borderRadius: 8,
                  padding: "6px 8px",
                  cursor: "pointer",
                  color: copiedId === item.id ? "var(--green)" : "var(--text2)",
                  display: "inline-flex",
                  alignItems: "center",
                  flexShrink: 0,
                }}
              >
                {copiedId === item.id ? Icons.check(14) : Icons.copy(14)}
              </button>
            </div>
          ))}
        </div>
      </Card>

      {/* Support Developer */}
      <Card style={{ padding: 28 }}>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--green)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>
            Keep OutReachForge Free &amp; Open
          </div>
          <h3 style={{ fontFamily: "var(--font-display)", fontSize: 21, fontWeight: 800, color: "var(--text0)", margin: 0 }}>
            Support the Developer
          </h3>
          <p style={{ color: "var(--text2)", fontSize: 13.5, marginTop: 8, maxWidth: 760, lineHeight: 1.65 }}>
            OutReachForge gives you unlimited inboxes, AI-powered personalization, P2P warmup, and a full Unibox with zero monthly subscription fees. If this platform saves you money or helps you close deals, consider fueling future updates, faster releases, and new integrations. Every contribution—big or small—directly supports ongoing development!
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 18 }}>
          {SUPPORT_CHANNELS.map((ch) => (
            <div
              key={ch.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 18,
                background: "var(--bg0)",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15, color: "var(--text0)" }}>{ch.title}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text2)", marginTop: 2 }}>{ch.network}</div>
                </div>
                <Chip color={ch.color}>{ch.badge}</Chip>
              </div>

              <div
                style={{
                  background: "#ffffff",
                  border: "1px solid var(--border)",
                  borderRadius: 12,
                  padding: 12,
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <img
                  src={ch.qr}
                  alt={`${ch.title} QR Code`}
                  style={{ width: 176, height: 176, objectFit: "contain", borderRadius: 8 }}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  background: "#ffffff",
                  border: "1px solid var(--border)",
                  borderRadius: 9,
                  padding: "8px 10px",
                }}
              >
                <code
                  style={{
                    flex: 1,
                    fontSize: 11.5,
                    fontFamily: "var(--font-mono)",
                    color: "var(--text0)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={ch.value}
                >
                  {ch.value}
                </code>
                <button
                  onClick={() => copyText(ch.value, ch.title, ch.id)}
                  title={`Copy ${ch.title}`}
                  style={{
                    border: "1px solid var(--border)",
                    background: "var(--bg0)",
                    borderRadius: 7,
                    padding: "6px 8px",
                    cursor: "pointer",
                    color: copiedId === ch.id ? "var(--green)" : "var(--text1)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11.5,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {copiedId === ch.id ? Icons.check(13) : Icons.copy(13)}
                  <span>{copiedId === ch.id ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </Section>
  );
};
