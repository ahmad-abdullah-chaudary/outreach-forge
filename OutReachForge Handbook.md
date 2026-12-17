# OutReachForge Handbook

**Version**: `1.0.3`  
**Author**: Ahmad Abdullah Chaudary ([Chaudary Global](https://chaudaryglobal.com))  
**Repository**: https://github.com/ahmad-abdullah-chaudary/outreach-forge

---

## 1. Introduction & Philosophy

**OutReachForge** is a private, local-first cold email infrastructure, deliverability, warmup, and AI-assisted sales engagement platform. It is engineered to give email marketing agencies, sales teams, and solo founders 100% ownership of their sending infrastructure, prospect data, and AI keys—without per-inbox or per-seat SaaS markups (`$0/month` vs `$1,164–$4,296+/year` for SaaS alternatives).

### Deployment Modes
1. **Desktop Mode (`OUTREACHFORGE_DESKTOP=1`)**: Runs inside Electron with embedded SQLite (`%APPDATA%\OutReachForge\outreachforge.db`) and an in-process persistent job queue (`DesktopJob` table). Requires zero external services.
2. **Server Mode (Default)**: Runs on Node.js + PostgreSQL + Redis/BullMQ with 4 dedicated worker processes (`cronWorker`, `emailWorker`, `replyMonitor`, `warmupWorker`).

---

## 2. First-Time Setup & Role-Based Access Control (RBAC)

- **Initial Admin Setup**: On a fresh installation with `0` users in the database, the sign-in screen automatically switches to **First-Time Admin Setup** (`GET /api/auth/setup-status`, `POST /api/auth/setup`). Once the first Admin is created, `/api/auth/setup` is permanently locked.
- **Team Roles** (managed in **Team** / `Users.jsx`):
  - `admin`: Full access to infrastructure (Domains, Inboxes, Warmup, Settings, Team, API Keys, Webhooks, Workspaces).
  - `campaign_manager`: Can manage Campaigns, Sequences, Leads, Unibox, AI Queue, and CRM Pipeline.
  - `viewer`: Read-only access to dashboards and analytics.

---

## 3. Infrastructure Setup (Domains & Email Accounts)

### Domains
1. Add your sending domain in **Domains**.
2. Configure **SPF**, **DKIM**, and **DMARC** TXT records at your DNS registrar, then click **Verify Protocols**.
3. Optionally set a **Custom Tracking Subdomain** (e.g., `track.yourdomain.com`) as a `CNAME` pointing to your OutReachForge host and click **Verify CNAME**.
4. Run **Blacklist Check** to query DNSBL lists before launching.

### Email Accounts (Inboxes)
- Supports **14 provider presets** (Google Workspace, Microsoft 365, Outlook.com, Zoho, Yahoo, Hostinger, iCloud, Namecheap, Mailgun, SendGrid, Amazon SES, Brevo, Postmark, and Custom SMTP/IMAP).
- Use **Bulk CSV Import** (`email,display_name,smtp_host,smtp_port,smtp_user,smtp_pass,imap_host,imap_port,daily_limit`) to onboard dozens of mailboxes at once.
- Use **Test All SMTP** to verify credentials across all accounts, and configure per-inbox **Signatures** + **Auto-Ramp** (`5 → 10 → 20 → 35/day`).
- All SMTP/IMAP passwords are encrypted at rest with **AES-256-GCM** (`ENCRYPTION_KEY`).

---

## 4. Warmup & Deliverability Suite

- **P2P Warmup + Seed Network** (`warmupWorker.js`): Pairs active/warming inboxes and custom warmup seeds to exchange natural plain-text threads.
- **IMAP Spam Rescue**: Inspects `Junk` / `Spam` folders on peer inboxes, moves tagged warmup messages back to `INBOX`, marks them `Seen`/`Flagged`, and sends in-thread replies.
- **1-Click Inbox Placement Test** (`POST /api/deliverability/placement-test`): Sends a diagnostic token email to configured IMAP seed accounts and reports whether it landed in **Primary**, **Promotions**, or **Spam**.
- **Auto-Protection Thresholds**: Domains automatically throttle/lock if bounce rate exceeds `5%` or spam rate exceeds `0.3%`, with manual override available on the **Deliverability** page.

---

## 5. Leads, Verification & AI Website Enrichment

- **CSV Import & Mapping**: Upload `.csv` files, map headers to standard fields or `custom:<key>`, and inspect custom variables per lead.
- **Email Verification** (`verifier.js`):
  - **MX Verify**: Checks syntax, disposable domains, role accounts (`info@`, `admin@`), and DNS `MX` records.
  - **Deep Verify (SMTP)**: Performs an SMTP `RCPT TO` handshake and random-address **Catch-All** probe on port 25.
- **AI Website Enrichment** (`POST /api/leads/enrich`): Safely fetches each lead's website homepage/meta text and uses your BYOK AI provider to populate `{{ai_icebreaker}}` and `{{pain_point}}` in `Lead.custom_fields`.

---

## 6. Sequences, A/B Auto-Winner & Campaigns

- **Sequences**: Build multi-step sequences with `delay_days`, `{spintax|variations}`, `{{first_name}}` / `{{custom_fields}}`, live preview, and spam-word detection.
- **A/B/Z Variants + Auto-Winner**: Add up to 5 variants per step. Once total sends reach `winner_min_sends` (default `100`), `emailWorker.js` shifts `85%` of traffic to the highest-reply-rate variant.
- **Campaigns**:
  - Select **Active Sending Days** (`Mon–Sun`), **Send Window** (`08:00–18:00`), **Timezone Mode** (`lead_local` vs server), **Daily Limit**, and **Domain Hourly Cap**.
  - **ESP Matching**: `cronWorker.js` checks recipient MX records and prefers matching Google/Microsoft senders when available.
  - **Plain-Text Mode**: Disables HTML wrappers, open pixels, and link rewriting for maximum Primary-tab placement.
  - **Stop on Company Reply**: Automatically pauses remaining prospects from the same corporate domain in the campaign once one colleague replies.
  - **Subsequences**: Trigger secondary campaigns automatically on `interested`, `out_of_office`, or `neutral` status.

---

## 7. Unibox, AI SDR Queue, Smart OOO & CRM Pipeline

- **3-Pane Unibox**: Filter by `All Replies`, `Unread`, `Interested`, `Meeting Booked`, `Won`, `Out of Office`, `Not Interested`, `Opt-Out`, `Snoozed`, or `All Activity`.
- **Productivity Tools**: Canned reply templates, snooze (`1d/3d/7d`), bulk status updates, CC/Forward, and keyboard shortcuts (`J`/`K` navigate, `R` focus composer, `1`/`2`/`3` tag status).
- **AI Autopilot SDR Queue**: `replyMonitor.js` automatically generates draft replies for `interested` and `neutral` leads (injecting your `booking_url` from Settings) into an **Approve & Send** queue.
- **Smart OOO Rescheduler**: Detects Out-of-Office replies, extracts return dates via regex + AI fallback (`oooParser.js`), sets `status = ooo_paused`, and automatically resumes the lead on `return_date + 1 day`.
- **CRM Pipeline**: 5-stage Kanban board (`Interested`, `Meeting Booked`, `Proposal Sent`, `Closed Won`, `Closed Lost`) with deal values and revenue totals.

---

## 8. BYOK AI Copilot Providers

Configure your provider in **Settings → AI Copilot**:
- **OpenRouter** (`https://openrouter.ai/api/v1`)
- **OpenAI** (`https://api.openai.com/v1`)
- **Claude / Anthropic** (`https://api.anthropic.com/v1`)
- **Google Gemini** (`https://generativelanguage.googleapis.com/v1beta`)
- **DeepSeek** (`https://api.deepseek.com/v1`)
- **OpenAI-Compatible** (Ollama, Groq, Together, LM Studio — custom Base URL + Model)

---

## 9. Multi-Workspace, Webhooks & Booking Sync

- **Multi-Workspace & Public Funnel**: Create isolated client workspaces from the sidebar switcher, share read-only **Client Portal** links (`/portal/:token`), and enable **Settings → Public Funnel (Free)** (`Tailscale Funnel` or `Cloudflare Tunnel`) to expose your local engine over a free permanent HTTPS URL (`https://your-pc.ts.net`) for remote tracking, unsubscribe, portals, and booking webhooks.
- **Outbound Webhooks**: Signed with `X-OutReachForge-Signature` (HMAC-SHA256). Includes 1-click recipes for Slack, Discord, and CRM sync.
- **Inbound Booking Sync**: Point **Cal.com** or **Calendly** webhooks to `POST /api/public/booking-webhook` to mark prospects as `meeting_booked` and halt follow-ups automatically.

---

## 10. Troubleshooting

- **Port 5555 already in use**: Run `force-stop.bat` or close any existing background tray instance of OutReachForge before relaunching.
- **Gmail/Workspace SMTP auth errors**: Ensure 2FA is enabled and use a 16-character **App Password** instead of your account password.
- **Desktop Data Location**: `%APPDATA%\OutReachForge\outreachforge.db` and `%APPDATA%\OutReachForge\desktop-secrets.json`. Back up these two files to preserve all campaigns, encrypted inboxes, and history.
