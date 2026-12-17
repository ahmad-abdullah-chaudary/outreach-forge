<div align="center">
  <img src="frontend/public/favicon.svg" alt="OutReachForge Logo" width="92" height="92" />
  <h1>OutReachForge</h1>
  <p><strong>Zero-Subscription Cold Email Infrastructure, P2P Warmup, Unified Unibox &amp; BYOK AI Copilot</strong></p>
  <p>
    A complete, private, local-first alternative to Instantly.ai &amp; Smartlead — built for email marketing agencies, B2B teams, and solo founders who want unlimited scale at <strong>$0/month</strong>.
  </p>
  <p>
    <a href="https://github.com/ahmad-abdullah-chaudary/outreach-forge/releases"><img src="https://img.shields.io/badge/release-v1.0.3-2563eb?style=flat-square" alt="Release v1.0.3" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-059669?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20Docker-0f172a?style=flat-square" alt="Platform" />
    <img src="https://img.shields.io/badge/AI-BYOK%20Multi--Provider-7c3aed?style=flat-square" alt="BYOK AI" />
  </p>
</div>

---

## Table of Contents

- [What OutReachForge Can Do](#what-outreachforge-can-do)
- [Why OutReachForge Is Gold for Agencies & Individuals](#why-outreachforge-is-gold-for-agencies--individuals)
- [Real-World Use Cases](#real-world-use-cases)
- [Cost Comparison: OutReachForge vs. SaaS](#cost-comparison-outreachforge-vs-saas)
- [Screenshots](#screenshots)
- [Complete Feature Matrix](#complete-feature-matrix)
- [Architecture Overview](#architecture-overview)
- [Installation & Quick Start](#installation--quick-start)
  - [Windows Desktop Installer (Zero Dependencies)](#option-a-windows-desktop-installer-zero-dependencies)
- [Documentation & Handbook](#documentation--handbook)
- [Contributing Guidelines](#contributing-guidelines)
- [License](#license)
- [Developer & Support](#developer--support)

---

## What OutReachForge Can Do

OutReachForge puts an enterprise cold-email stack under your full control—**with zero per-seat or per-inbox SaaS fees**:

- **Connect Unlimited Inboxes** across Google Workspace, Microsoft 365, Zoho, Hostinger, Amazon SES, Mailgun, SendGrid, Brevo, Postmark, or any custom SMTP/IMAP server.
- **Protect Sender Reputation Automatically** via P2P warmup, IMAP spam-folder rescue, auto-ramping daily limits, DNS (SPF/DKIM/DMARC/CNAME) verification, DNSBL checks, and 1-click Inbox Placement Testing.
- **Run Intelligent Multi-Step Campaigns** with A/B/Z auto-winner variants, `{spintax}`, `{{custom_fields}}`, day-of-week schedules, timezone-local send windows, ESP matching, plain-text mode, and behavioral subsequences.
- **Manage Replies & Close Deals in One Place** with a 3-pane Unibox (templates, snooze, CC/Forward, keyboard shortcuts), a 5-stage CRM Pipeline, and Cal.com/Calendly auto-stop booking sync.
- **Automate with Your Own AI Key (BYOK)** using OpenRouter, OpenAI, Claude, Gemini, DeepSeek, or local/custom OpenAI-compatible endpoints (Ollama, Groq, Together, LM Studio).

---

## Why OutReachForge Is Gold for Agencies & Individuals

- **Zero Subscription Tax**: Stop paying `$97–$358+/month` just to send emails from your own SMTP/IMAP accounts. Scale to 50, 200, or 1,000+ inboxes with **$0 software fees**.
- **100% Data Ownership & Privacy**: Your prospect lists, reply threads, warmups, and API credentials stay encrypted on your own machine or private server—never shared on multi-tenant SaaS infrastructure.
- **Agency-Ready Client Isolation**: Switch between client workspaces in one click and send clients live, read-only **Client Portal** reporting links (`/portal/:token`).
- **Raw-Cost BYOK AI**: Plug in OpenAI, Claude, Gemini, DeepSeek, OpenRouter, or free local Ollama models—no 10x AI credit markups.
- **1-Click Windows App + Auto-Updates**: Install `OutReachForge Setup 1.0.3.exe` in seconds with zero PostgreSQL or Redis setup, and receive seamless in-app update notifications with changelogs.
- **Free-Forever Public Funnel (Zero `localhost` Limits)**: Built-in **Tailscale Funnel** (`https://your-pc.ts.net`) & **Cloudflare Quick Tunnel** integration in **Settings → Public Funnel (Free)** so open/click tracking, one-click unsubscribe, Cal.com/Calendly webhooks, and Client Portals work publicly at `$0/forever`.

---

## Real-World Use Cases

1. **Lead Generation & Cold Email Agencies**: Manage separate workspaces per client, warm up dozens of domains in parallel, monitor every reply in one Unibox, and share read-only campaign portals.
2. **B2B SaaS Founders & Indie Hackers**: Launch outbound from day one without burning runway on SaaS tools—use AI website enrichment (`{{ai_icebreaker}}`) to book founder-led demos.
3. **Recruiters & Executive Search Firms**: Reach passive candidates with Plain-Text Only mode, company-domain reply stopping, and OOO return-date rescheduling.
4. **Consultants, Freelancers & Service Providers**: Run hyper-targeted local/industry campaigns, track deals in the 5-stage CRM Pipeline, and auto-stop sequences when prospects book on Cal.com or Calendly.

---

## Cost Comparison: OutReachForge vs. SaaS

| Feature / Tier | OutReachForge | Instantly.ai (Hypergrowth + CRM + Add-ons) | Smartlead (Pro Plan) |
| :--- | :--- | :--- | :--- |
| **Monthly Software Cost** | **$0 / month (Free Forever)** | `$97 – $358+ / month` | `$94 – $174+ / month` |
| **Annual Software Cost** | **$0 / year** | `$1,164 – $4,296+ / year` | `$1,128 – $2,088+ / year` |
| **Sending Inboxes & Warmup** | **Unlimited** | Tier-capped / paid add-ons | Tier-capped |
| **Multi-Workspace / Client Portals** | **Included** | Extra / Higher tiers | Paid per client |
| **Email Verification (MX + SMTP)** | **Included (Local & Free)** | Paid credits | Paid credits |
| **AI Copilot (Icebreakers, SDR, OOO)** | **BYOK (Raw API cost or free local Ollama)** | Credit-gated | Paid add-on |
| **Data & Credential Privacy** | **100% Local / Private** | Cloud multi-tenant | Cloud multi-tenant |

---

## Screenshots

### Overview & Infrastructure Readiness
![OutReachForge Overview](docs/screenshots/overview.png)

### Unified Master Unibox & AI SDR Queue
![OutReachForge Unibox](docs/screenshots/unibox.png)

### Lead CRM, MX/SMTP Verification & AI Enrichment
![OutReachForge Leads](docs/screenshots/leads.png)

---

## Complete Feature Matrix

| Category | Capabilities |
| :--- | :--- |
| **Sending Accounts** | Unlimited SMTP/IMAP accounts, 14 provider presets, Bulk CSV Inbox Import, Test All SMTP, per-inbox signatures, AES-256-GCM encrypted credentials |
| **Campaign Engine** | Multi-step sequences, A/B/Z variants with Auto-Winner, `{spintax}`, live preview & spam-word checker, day-of-week schedules, lead-local timezone windows, cross-inbox domain hourly throttling, ESP matching, Plain-Text Only mode, Stop on Company Reply, Subsequences |
| **Deliverability & Warmup** | P2P warmup + custom seed pools, IMAP Junk/Spam rescue & auto-reply, Auto-Ramp daily limits (`5 → 10 → 20 → 35/day`), 1-Click Inbox Placement Test (`Primary`/`Promotions`/`Spam`), SPF/DKIM/DMARC/CNAME checks, DNSBL blacklist audit |
| **Lead Verification & CRM** | CSV uploader with header column mapping, Lead Inspector, pagination, local MX/disposable/role verifier, Deep SMTP `RCPT TO` + Catch-All detector, 5-stage CRM Pipeline Kanban with deal value tracking |
| **Unibox** | 3-pane master inbox, threaded `In-Reply-To`/`References` replies, canned reply templates, snooze (`1d`/`3d`/`7d`), bulk status actions, CC/Forward, `J`/`K`/`R`/`1`/`2`/`3` keyboard shortcuts |
| **BYOK AI Copilot** | OpenRouter, OpenAI, Claude, Gemini, DeepSeek & OpenAI-Compatible; Bulk AI Website Scraper (`{{ai_icebreaker}}`, `{{pain_point}}`), Sequence/Spintax Generator, AI Reply Drafter, AI Autopilot SDR Queue, Smart OOO Return-Date Rescheduler |
| **Agency & Security** | Multi-Workspace client isolation, read-only Client Portals (`/portal/:token`), First-Time Admin Setup, RBAC (`admin`, `campaign_manager`, `viewer`), Global DNC, RFC 8058 One-Click Unsubscribe, HMAC-SHA256 Webhooks, Cal.com/Calendly booking sync |

---

## Architecture Overview

```text
OutReachForge/
├── frontend/          # React 19 + Vite UI (Bricolage Grotesque, light-only design system)
├── backend/           # Express 5 API, Prisma ORM, Nodemailer/ImapFlow & 4 background workers
│   ├── prisma/        # PostgreSQL (schema.prisma) & Desktop SQLite (schema.sqlite.prisma)
│   ├── utils/         # aiClient, verifier, enrichment, oooParser, subsequences, db, desktopQueue
│   └── workers/       # cronWorker, emailWorker, replyMonitor, warmupWorker
├── desktop/           # Electron + electron-builder (NSIS Windows installer, tray & auto-secrets)
├── docs/              # Screenshots & visual documentation
└── OutReachForge Handbook.md
```

---

## Installation & Quick Start

### Windows Desktop Installer (Zero Dependencies)
1. Download **`OutReachForge Setup 1.0.3.exe`** from [GitHub Releases](https://github.com/ahmad-abdullah-chaudary/outreach-forge/releases).
2. Run the installer and launch **OutReachForge**.
3. Complete the **First-Time Admin Setup** (Full Name, Email, Password).
4. Data is persisted locally in `%APPDATA%\OutReachForge\outreachforge.db` using embedded SQLite and an in-process job queue — **no PostgreSQL or Redis setup required**.

---

## Documentation & Handbook

For deep operational details—including DNS setup, warmup ramp curves, BYOK AI prompts, webhook HMAC verification, and API endpoints—read the full **[OutReachForge Handbook](OutReachForge%20Handbook.md)**.

---

## Contributing Guidelines

Contributions, bug reports, and feature proposals are welcome:
1. **Fork** the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. **Follow existing patterns**: keep backend routes RBAC-protected, support both PostgreSQL and Desktop SQLite (`utils/db.js`), and keep UI components consistent with `frontend/src/components/UI.jsx`.
3. **Verify before opening a PR**:
   - Run `node --check` on modified backend files.
   - Run `cd frontend && npm run build` and ensure zero build errors.
4. **Never commit secrets**: do not include `.env`, `*.db`, API keys, or `.pfx` certificates.
5. Open a Pull Request describing the problem, solution, and testing performed.

---

## License

Released under the **[MIT License](LICENSE)** — Copyright © 2026 **Ahmad Abdullah Chaudary (Chaudary Global)**.

---

## Developer & Support

- **Developer**: **Ahmad Abdullah Chaudary**
- **Email**: [ahmadabdullahchaudary@gmail.com](mailto:ahmadabdullahchaudary@gmail.com)
- **GitHub**: [github.com/ahmad-abdullah-chaudary](https://github.com/ahmad-abdullah-chaudary)
- **LinkedIn**: [linkedin.com/in/ahmad-abdullah-chaudary](https://www.linkedin.com/in/ahmad-abdullah-chaudary)
- **Organization**: [Chaudary Global](https://chaudaryglobal.com) · [info@chaudaryglobal.com](mailto:info@chaudaryglobal.com)

If OutReachForge saves you recurring SaaS fees or helps power your outreach, consider supporting ongoing development:
- **Payoneer**: `ahmadabdullahchaudary@gmail.com`
- **Binance UID**: `573493421`
- **Bitcoin (BTC)**: `1C7w4x5mbkxYedKQVQJboFrbPGtdSJHY7i`
- **USDT (BEP-20)**: `0xf756ffee4a07e8e52f002920f3dc472af859e4a1`
- **Sponsorship & Partnership Requests**: Love OutReachForge and want to sponsor ongoing maintenance or help build more tools like this? Email **[ahmadabdullahchaudary@gmail.com](mailto:ahmadabdullahchaudary@gmail.com?subject=OutReachForge%20Sponsorship%20Inquiry)** or **[info@chaudaryglobal.com](mailto:info@chaudaryglobal.com)**.
