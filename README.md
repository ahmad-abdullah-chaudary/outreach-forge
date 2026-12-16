<div align="center">
  <img src="frontend/public/favicon.svg" alt="OutReachForge Logo" width="84" height="84" />
  <h1>OutReachForge</h1>
  <p><strong>Self-Hosted Cold Email Infrastructure, P2P Warmup, Unibox &amp; BYOK AI Copilot</strong></p>
  <p>
    A local, zero-subscription alternative to Instantly.ai — available as a 1-click Windows Desktop Installer (<code>.exe</code>) or full-stack PostgreSQL + Redis deployment.
  </p>
</div>

---

## Core Capabilities

### Sending & Campaign Intelligence
- **Unlimited Email Accounts**: Connect Google Workspace, Microsoft 365, Zoho, Hostinger, Amazon SES, Mailgun, SendGrid, Brevo, Postmark, or custom SMTP/IMAP via single setup or **Bulk CSV Import** + **Test All SMTP**.
- **Multi-Step Sequences & A/B/Z Variants**: Follow-up delays, `{spintax}`, `{{custom_fields}}`, live preview, spam-word checker, and **Auto-Winner Selection** once statistical send thresholds are reached.
- **Smart Scheduling & Throttling**: Day-of-week sending schedules (`Mon–Sun`), timezone-aware send windows, cross-inbox per-domain hourly caps, **ESP Matching** (Google-to-Google, Microsoft-to-Microsoft), **Plain-Text Mode**, and **Stop on Company Reply**.
- **Automated Subsequences**: Automatically enroll leads into secondary follow-up sequences based on reply intent (`interested`, `out_of_office`, `neutral`).

### Deliverability, Warmup & Verification
- **P2P Warmup + IMAP Spam Rescue**: Peer-to-peer warmup network with automatic Junk/Spam rescue, organic replies, and **Auto-Ramp Daily Limits** (`5 → 10 → 20 → 35/day`).
- **1-Click Inbox Placement Test**: Send diagnostic emails to seed accounts and inspect real **Primary vs. Promotions vs. Spam** placement via IMAP.
- **DNS & Blacklist Diagnostics**: Live SPF, DKIM, DMARC, custom CNAME tracking domain verification, and DNSBL blacklist checks.
- **Local Email Verifier**: Syntax, disposable-domain, role-account, DNS `MX` verification, plus **Deep SMTP `RCPT TO` Handshake & Catch-All Detection**.

### Unibox, CRM Pipeline & Multi-Workspace
- **3-Pane Master Unibox**: Threaded `In-Reply-To` / `References` replies, canned templates, snooze (`1d/3d/7d`), CC/Forward, per-inbox signatures, bulk status actions, and keyboard shortcuts (`J`/`K`/`R`/`1`/`2`/`3`).
- **5-Stage CRM Pipeline**: Kanban deal board (`Interested`, `Meeting Booked`, `Proposal Sent`, `Closed Won`, `Closed Lost`) with deal value & revenue tracking.
- **Multi-Workspace & Client Portals**: Isolate client domains, inboxes, leads, campaigns, and webhooks with shareable read-only client reporting links (`/portal/:token`).

### BYOK AI Copilot (Bring Your Own API Key)
Supports **OpenRouter**, **OpenAI**, **Claude (Anthropic)**, **Gemini**, **DeepSeek**, and **OpenAI-Compatible** endpoints (Ollama, Groq, Together, LM Studio):
- **Bulk AI Website Scraper + Icebreaker Enrichment**: Scrapes lead websites and populates `{{ai_icebreaker}}` & `{{pain_point}}`.
- **AI Sequence & Spintax Generator**: Generates multi-step sequences and natural spintax variations.
- **AI Autopilot SDR Queue**: Drafts tailored replies for `Interested` and `Neutral` threads in a human-in-the-loop **Approve & Send** queue (with Cal.com/Calendly link injection).
- **Smart OOO Return-Date Rescheduler**: Extracts return dates from Out-of-Office replies and automatically resumes follow-ups on `return_date + 1 day`.

---

## Quick Start

### Option A: Windows Desktop App (Zero Dependencies)
1. Download and run **`OutReachForge Setup 1.0.0.exe`** from [GitHub Releases](https://github.com/ahmad-abdullah-chaudary/outreach-forge/releases).
2. On first launch, complete the **First-Time Admin Setup** (Name, Email, Password).
3. Data is stored locally in `%APPDATA%\OutReachForge\outreachforge.db` using embedded SQLite and an in-process job queue — no PostgreSQL or Redis installation required.

### Option B: Developer / Self-Hosted Stack (PostgreSQL + Redis)
```bash
# 1. Install dependencies
cd backend && npm install
cd ../frontend && npm install

# 2. Configure backend/.env (DATABASE_URL, REDIS_URL, JWT_SECRET, ENCRYPTION_KEY)
cd ../backend
npx prisma db push
npx prisma generate

# 3. Build frontend & start API + workers
cd ../frontend && npm run build
cd ../backend && npm start
```

### Build the Windows Desktop Installer Yourself
```bash
cd frontend && npm run build
cd ../desktop && npm install && npm run dist
```
The NSIS installer is output to `desktop/dist-installer/`.

---

## Developer & Support

- **Developer**: **Ahmad Abdullah Chaudary**
- **Email**: [ahmadabdullahchaudary@gmail.com](mailto:ahmadabdullahchaudary@gmail.com)
- **GitHub**: [github.com/ahmad-abdullah-chaudary](https://github.com/ahmad-abdullah-chaudary)
- **LinkedIn**: [linkedin.com/in/ahmad-abdullah-chaudary](https://www.linkedin.com/in/ahmad-abdullah-chaudary)
- **Organization**: [Chaudary Global](https://chaudaryglobal.com) ([info@chaudaryglobal.com](mailto:info@chaudaryglobal.com))

If OutReachForge saves you recurring SaaS costs or helps power your outreach, consider supporting ongoing development:
- **Binance UID**: `573493421`
- **Bitcoin (BTC)**: `1C7w4x5mbkxYedKQVQJboFrbPGtdSJHY7i`
- **USDT (BEP-20)**: `0xf756ffee4a07e8e52f002920f3dc472af859e4a1`
