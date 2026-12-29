# KI Usage Tracker

A web application + browser extension that tracks the **real cost** of using AI across nine sources — claude.ai subscription, Anthropic Console API keys, Claude Code, OpenCode Go, z.ai GLM Coding Plan, ChatGPT Codex, OpenAI API usage, and Cline coding assistant — and surfaces it as a single number on a unified dashboard with proactive alerts.

**Status**: ✅ Phase 5 — Multi-Source Cost Tracker (live on VPS, Plan-B architecture, multi-user auth)

---

## 🔑 Sign Up (hosted instance)

> This section applies to the publicly hosted instance at `https://ki-usage-tracker.wolfinisoftware.de/`. Skip it if you are running locally — local dev has no auth by default.

1. **Visit the dashboard URL** in your browser. You will be redirected to the login page.
2. **Enter your email address** and click "Magic-Link senden". Check your inbox for a login email (valid for 15 minutes, single-use).
3. **Click the link** in the email. You are now logged in with a 30-day rolling session — no password needed.
4. **Generate an API token**: open **Settings → API Token**, click "Generate", and copy the token. This is what the extension uses to authenticate its sync calls.
5. **Install the extension** (see §4 of Quick Start below) and paste the token into the extension popup's "⚙️ Verbindung" panel → **API Token** field → "Speichern".

> **Mail deliverability tip:** the sender domain must have valid SPF, DKIM, and DMARC records, or magic-link emails may land in spam. Check `Settings → Admin` if you are the first user; the first registered email address is automatically granted the admin role.

---

## 🎯 What it does

The dashboard tells you, in one number, what your AI tools actually cost you this month. It pulls from eight otherwise-disconnected places:

1. **claude.ai/settings/usage** — the consumer subscription page (Plan name, Zusatznutzung, weekly limits)
2. **platform.claude.com/settings/keys** — Anthropic Console workspace API keys + their cumulative cost
3. **platform.claude.com/claude-code** — Claude Code keys with cost + lines-of-code metrics
4. **opencode.ai** — OpenCode Go workspace subscription usage quotas (plan, continuous/weekly/monthly usage %)
5. **z.ai** — GLM Coding Plan subscription (plan name + price from `/my-plan`, 5h/weekly/monthly quota % + absolute reset times from `/usage`)
6. **chatgpt.com/codex/cloud/settings/analytics** — ChatGPT Pro/Plus Codex usage (5h/weekly/monthly limits, credits, plan name)
7. **platform.openai.com/usage** — OpenAI API month-to-date spend (organization, tokens, requests, cost)
8. **Cline** — KI-Coding-Assistent (VS Code). Plan-basiertes Abo mit Live-Scraper für Subscription-Seite (5h/Weekly/Monthly Limits). Preis wird in den Dashboard-Einstellungen konfiguriert.

The system uses a **hybrid scraping architecture**: a **server-side Playwright scraper** on the Oracle VM handles sources without Cloudflare (OpenAI API, Claude.ai), while the **browser extension** scrapes Cloudflare-protected sites (platform.claude.com, chatgpt.com, opencode.ai, z.ai) in the user's real Chrome session. Both post to the same backend API, and the React dashboard renders the combined data.

### Why scraping, not the Anthropic API?

The official Usage/Cost API requires an Admin Key (organization-level credential). This tool was built for users who *don't* have one but can log into the same pages a human would. The extension reuses your already-logged-in browser session and pulls the same numbers Anthropic shows you — no extra credentials, no extra billing surface.

> **Trade-off:** scraping is fragile. If Anthropic redesigns one of the pages, that source breaks until the selectors are updated. The extension fails open: when one scraper can't find data, it logs and skips, the other sources still work.

---

## ✨ Features

### Cost tracking
- **Seven sync sources + one plan-based**: claude.ai (every 10 min), Anthropic Console (every 24h), Claude Code (every 24h, 5 min offset), OpenCode Go (every 24h, 7 min offset), z.ai GLM Coding Plan (every 24h, 9 min offset), Billing/Credit balance (every 6h), **Cline** (live scraper from `app.cline.bot/dashboard/subscription` via hard-sync), plus **OpenCode API** as a plan-based subscription. Configurable; manual triggers from the popup or the service-worker console.
- **Plan subscription pricing** in an editable Settings table (Pro 18 €, Max 5x 99 €, Max 20x 199 €, Team 30 €, OpenCode Go $10, GLM Coding Lite ~15 €). Anthropic plans are seeded once; OpenCode Go price is auto-fetched daily from opencode.ai/go; the z.ai plan price is scraped live from `/my-plan` per sync and converted USD→EUR (manual edits in the table are preserved).
- **USD → EUR conversion** via [Frankfurter](https://api.frankfurter.app) (ECB-backed, free, no API key). Refreshed daily; falls back to the last persisted rate if the API is briefly unreachable.
- **Self-maintaining model pricing**: bundled snapshot covers Claude 4.x (Opus 4.7, Sonnet 4.6, Haiku 4.5), 3.7 line, and legacy models. Daily LiteLLM sync keeps prices current as Anthropic ships new ones.
- **History retention**: claude.ai snapshots are kept one-per-day so monthly diffs and all-time totals survive even though the page only ever shows the current month.
- **Console model breakdown**: per-model cost table (last 24h + current month) scraped from the Anthropic Console cost page — shows which model drove a cost spike without visiting the Console manually.

### Proactive alerts
- **Low-Balance alert**: fires when API credits fall below a configurable % of the last top-up (default 20%). Delivers via dashboard banner, Chrome notification, and email.
- **Rate alert**: fires when today's API cost exceeds a configurable multiple of the 7-day daily average (default 3×, minimum $1 threshold). Same three channels.
- **Configurable thresholds**: low-balance % and rate multiplier adjustable in Settings → Account.
- **Cooldown**: at most one alert per type per 6 hours — no spam on repeated syncs.
- **Handoff alert**: when any usage quota (hourly/weekly/monthly/rolling) reaches ≥90%, the system creates an AGENTS.md handoff entry + git commit via launchd (stündlich), so a follow-up agent can take over without data loss. Dashboard banner + Popup-Banner warnen.

### Dashboard
- **Übersicht (Overview)**: hero number in EUR, alert banners (low-balance / rate spike) at the top, "Aktive Abos" subscription summary bar, status cards (Plan, Wochenlimits with colour-shifting progress bars, Budget, **Anthropic API card** with workspace breakdown + balance + daily burn rate, OpenCode Go and z.ai usage-quota cards, Codex limits, OpenAI/OpenCode API costs), forecast card extrapolating today's daily rate to month-end, monthly trend block (≥ 2 months), sync-status footer.
- **Modelle (Models)**: per-key detail table (key/member, source badge, workspace, cost, lines, last sync) with a per-model cost breakdown panel (last 24h / current month toggle) — pinpoints which model drove a spike without opening the Console.
- **Gesamtkosten (Combined cost)**: same per-key table, plus a clearer "this month vs. all-time" split with a collapsible monthly breakdown (Plan-Abo + Zusatznutzung + total per month), and OpenCode Go + z.ai cards showing usage progress bars with reset timers.
- **Recommendations**: multi-provider insights driven by live sync data — provider cost ranking (biggest cost driver), subscription vs variable cost split, utilization cross-check across ALL providers (>75% limit warnings), plan right-sizing (claude.ai weekly usage), monthly-limit forecast, Claude Code key efficiency comparison. Plus an interactive model suggester for ad-hoc "which model for task X?" queries.
- **Settings**: **Provider-Übersicht** (8 farbcodierte Statuskarten aller Anbieter mit Plan, Kosten, Limits, Sync), editable Plan-Subscription pricing + editable Model token pricing + alert thresholds (low-balance % and rate multiplier). The selected plan is also the explicit sync opt-in: subscription providers are checked only while their plan remains selected; use the zero-cost **API Usage** entry to track a pay-as-you-go provider without adding a subscription charge.

### Architecture
- **Backend**: Node.js + Express + TypeScript (strict mode), SQLite, additive migrations.
- **Frontend**: React + TypeScript + Vite, Tailwind CSS. Same-origin XHRs in production; dev server uses Vite proxy.
- **Extension**: Chrome MV3 (v3.2.2), configurable Backend URL + API Token in the popup. Auto-sync: Hard-Sources (Tabs) alle 15min via chrome.alarms + Server-Scraper (Playwright) alle 1h via systemd timer. Manuell: **🔐 Sync geschützte Quellen** + Cookie-Export.
- **Server-Scraper**: Playwright TypeScript scrapers running on the VPS via systemd timer (every 1h). Handles 3 sources (Codex, OpenAI API, Claude.ai) using cookies auto-exported from the extension.
- **Hybrid sync**: 3 sources scraped server-side (1h Takt, Cookie-Export) + 5 sources scraped in-extension (httponly cookies encrypted by macOS Keychain — console, claude-code, z.ai, opencode-go, opencode-api). Sync-Kadenzen: Server-Scraper 1h · Extension Hard-Sync 15min · Popup-Refresh 15min · Handoff-Check 1h.
- **Proxy tunnel**: SOCKS5 via SSH reverse tunnel (microsocks on Mac + ssh -R) to route Playwright traffic through the residential IP, bypassing Cloudflare challenges.
- **VPS deployment**: Apache reverse-proxy + systemd unit + Let's Encrypt TLS + magic-link auth + automated health monitoring with email alerts.

---

## 📋 Prerequisites

- **Node.js**: Node 22 LTS >=22.22.2 or Node 24 LTS >=24.15.0 (22.x runs on the VPS).
- **Chrome / Chromium / Brave / Edge / Opera**: for the browser extension (MV3).
- **Firefox**: for the Firefox extension (MV2, `extension-firefox/`).
- **Pale Moon**: for the Pale Moon extension (XUL/UXP, `extension-palemoon/`).
- **SQLite**: the pinned `better-sqlite3` dependency includes native binaries for supported platforms. The container image installs with `npm ci --ignore-scripts` because npm 10/11 otherwise force an unnecessary node-gyp rebuild, then verifies the bundled prebuilds load.

---

## 🚀 Quick Start (local dev)

### 1. Clone the repository
```bash
git clone git@github.com:haraldweiss/Claude-KI-Usage-Tracker.git
cd Claude-KI-Usage-Tracker
```

### 2. Install dependencies
```bash
cd backend && npm install
cd ../frontend && npm install
```

### 3. Run the application
```bash
# Terminal 1 — Backend on port 3000
cd backend && npm run dev

# Terminal 2 — Frontend on port 5173
cd frontend && npm run dev
```

Or use the convenience scripts that handle both at once:
```bash
./start.sh      # Open both in new Terminal windows (macOS) / fall back to background mode
./status.sh     # Show what's running and from which directory
./stop.sh       # Stop both, plus any zombie backend watcher/vite processes
```

The scripts auto-detect when launched from a worktree and point the backend at the main repo's SQLite file so test runs and dev runs share the same data.

Backend development uses `tsx watch` to restart when TypeScript or JSON files under `backend/src` change. Jest type definitions match Jest 30. This removes the vulnerable `braces` dependency without a package override or a local fork.

### Tests & CI

```bash
cd backend  && npm ci && npm run lint && npx tsc --noEmit && npm test   # jest   — 39 suites / 312 tests
cd frontend && npm ci && npm run lint && npm run type-check && npm test -- --run  # vitest — 14 files / 115 tests
```

Lint (ESLint 8 with `@typescript-eslint/parser`, see AGENTS §3.9) reports **0 errors** in both
packages; remaining warnings (`no-explicit-any`, `react/no-unescaped-entities`) are informational.
ESLint deliberately has **no formatting rules** — Prettier owns formatting (`npm run format`), which
is why `indent`/`quotes`/`semi` were removed from the configs on 2026-09-29.

CI (`.github/workflows/ci.yml`) runs **lint + type-check + tests** for both packages on every push to
`main` and on every pull request — including Dependabot PRs, so dependency bumps are validated
before they reach `main`.

### 4. Install the extension

> **Version note**: the extension is at **v3.2.2** (MV3) for Chromium browsers. Incompatible with any v1.x install — remove the old version before loading this one.

#### Browser variants

| Variant | Directory | Engine | Popup | Scraping | Notes |
|---------|-----------|--------|-------|----------|-------|
| **Chrome / Edge / Opera** | `extension/` (shared) | Chromium MV3 | HTML + JS | `chrome.scripting` + `chrome.cookies` | 9 cost sources, progress bars, usage details |
| **Firefox** | `extension-firefox/` | Gecko MV2 | HTML + JS | `browser.tabs.executeScript` | Gleiche Features wie Chrome, MV2-adaptiert |
| **Pale Moon** | `extension-palemoon/` | Goanna/UXP | XUL + JS | XPCOM `nsICookieManager` | 9 cost sources, usage % details, XUL-nativ |

#### Chrome / Edge / Opera
1. Open `chrome://extensions` (bzw. `edge://extensions` / `opera://extensions`).
2. Enable Developer mode (top right).
3. Click "Load unpacked".
4. Select the `extension/` directory.
5. Click the Tracker icon in the toolbar → expand "⚙️ Verbindung":
   - **Local dev**: leave Backend-API URL = `http://localhost:3000/api` and the API Token field empty → "Speichern".
   - **Hosted instance**: set Backend-API URL to `https://your-domain/claudetracker/api`, paste the **API Token** from Settings → API Token → "Speichern". The extension sends `Authorization: Bearer <token>` on every request; no Basic-Auth credentials are needed.

#### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on…".
3. Select any file in `extension-firefox/` (e.g. `manifest.json`).
4. The extension is loaded temporarily (removed after restart). For permanent install, see [MDN: Signing and distribution](https://extensionworkshop.com/documentation/publish/distribute-sideloading/).

#### Pale Moon
1. Open `about:addons` → Tools for all add-ons → "Install add-on from file…"
2. Select `extension-palemoon/` (as a packaged .xpi or directly the unpacked directory).
3. Confirm the install prompt.
4. The popup opens via toolbar button or Tools → KI Usage Tracker.

### 5. Trigger your first sync
Log into the services you have enabled in **Settings → Provider-Übersicht**. The selected plan is the source of truth: an active subscription stays selected (and therefore stays in the monthly costs) until it is cancelled; providers without a selected plan are skipped. For pay-as-you-go APIs, select **API Usage** — it enables cost tracking without a monthly subscription charge. The **server-scraper** (every 1h) handles Codex, OpenAI API, and Claude.ai automatically. For the protected sources (Anthropic Console, Claude Code, z.ai, OpenCode Go), open the extension popup and click **🔐 Sync geschützte Quellen** — it opens only the enabled provider tabs, scrapes data, and posts to the backend.

> **Note:** When a scraper finds no existing tab it opens a new one as an **active, visible tab** to pass Cloudflare's bot-detection (hidden tabs trigger anti-bot challenges). Each scraper closes its own tab after the scrape. When "↻ Sync alle" is used, a single tab is shared across all nine scrapers and closed once at the end. Re-open the popup if it dismisses during this window.

For ad-hoc runs from the service-worker console:
```javascript
autoSync().then(console.log)         // claude.ai
consoleSync().then(console.log)      // console.anthropic.com
claudeCodeSync().then(console.log)   // platform.claude.com/claude-code
```
The dashboard at `http://localhost:5173` will populate within a few seconds.

---

## 🌐 VPS Deployment

The tracker is also deployable as a subpath of an existing Apache vhost — useful if you already host other things on a domain and don't want to spin up a separate one.

**Live at:** `https://ki-usage-tracker.wolfinisoftware.de/` (magic-link auth; this is the maintainer's instance, alias `claudetracker.wolfinisoftware.de`).

### How it works

| Layer | What lives where |
|---|---|
| Apache vHost | `/etc/httpd/conf.d/ki-usage-tracker.wolfinisoftware.de.conf` — `DocumentRoot /opt/ki-usage-tracker-frontend/dist` plus `ProxyPass /api/ → http://127.0.0.1:3001/api/`. SPA fallback rewrite via `.htaccess`-style `RewriteRule`. |
| Backend | **Docker-Container** `ki-usage-tracker` (nicht podman/Quadlet), Dist im Container unter `/app/dist/`, Volume-Mount `/opt/ki-usage-tracker-data:/app/data`. Env via Dockerfile. Listens auf `0.0.0.0:3001`. |
| Frontend | Static bundle unter `/opt/ki-usage-tracker-frontend/dist/` (Vite Build, mit `--base=/` statt Subpath). |
| DB | Host: `/opt/ki-usage-tracker-data/database.sqlite` → Container: `/app/data/database.sqlite` |
| Auth | **Application-level magic-link auth** (see Sign Up section above). Sessions via Cookie, API über Bearer Tokens. |
| TLS | Let's Encrypt cert für `claudetracker.wolfinisoftware.de` (vHost-ServerAlias). |

The frontend production build is plain same-origin (no `VITE_API_URL` prefix — API calls go to `/api/...` and Apache proxies to the backend).

### Server-Scraper (Playwright)

The server-scraper runs on the VPS via systemd timer (`ki-usage-scraper.timer`, every 1h). It uses Playwright with headless Chromium to scrape 3 cost sources:

| Source | File | Data extracted |
|---|---|---|
| Codex | `codex.ts` | ❌ Cloudflare (use extension sync) |
| OpenAI API | `openai-api.ts` | ✅ MTD spend, tokens, requests |
| Claude.ai | `claude-ai.ts` | ✅ Session spend (no active plan → 0) |

Cookies are auto-exported from the Chrome extension (v3.2.2+) and uploaded to `POST /api/cookies/upload`. The backend saves them to `/opt/claudetracker-data/cookies/`, symlinked to the server-scraper's cookie directory.

**Proxy tunnel** (for Cloudflare bypass): The server-scraper runs through a SOCKS5 proxy that routes traffic via the Mac's residential IP.

```bash
# On Mac (one-time):
brew install microsocks
microsocks -i 127.0.0.1 -p 1080 &

# SSH reverse tunnel (launchd-managed with KeepAlive):
#   plist: ~/Library/LaunchAgents/com.autossh.proxy-tunnel.plist
#   Logs:  ~/Library/Logs/autossh-proxy-tunnel.log
#   Start: launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.autossh.proxy-tunnel.plist
ssh -R 40000:localhost:1080 oracle-vm

# In /etc/systemd/system/ki-usage-scraper.service:
# Environment=PLAYWRIGHT_PROXY_URL=socks5://127.0.0.1:40000
```

**claudetracker Backend tunnel** (for local → oracle-vm:3001): Forwards port 3001 so benchmark results can be sent to the backend from the local machine.

```bash
# launchd-managed with autossh (KeepAlive + auto-restart):
#   plist: ~/Library/LaunchAgents/de.haraldweiss.claudetracker-tunnel.plist
#   Logs:  ~/Library/Logs/claudetracker-tunnel.log
#   Forward: -L 3001:127.0.0.1:3001 → opc@92.5.18.29
#   Start: launchctl load ~/Library/LaunchAgents/de.haraldweiss.claudetracker-tunnel.plist
#   Status: launchctl list | grep claudetracker
```

**Extension sync** (4 sources with httponly cookies): Open the popup and click **🔐 Sync geschützte Quellen**. The extension opens tabs for:

| Source | URL scraper | Data |
|---|---|---|
| Anthropic Console | `platform.claude.com/settings/keys` | Per-workspace API key costs |
| Claude Code | `platform.claude.com/claude-code/usage` | Per-member costs, lines, accept rate |
| z.ai | `z.ai/manage-apikey/coding-plan/` | Plan name, price, 5h/weekly/monthly quotas |
| OpenCode Go | `opencode.ai/workspace/.../go` | Plan name, continuous/weekly/monthly usage % |

Data from both pipelines flows to the same backend (`POST /api/usage/track`) and is displayed in the React dashboard.

### Ollama Benchmark Suite

A benchmark suite for local Ollama models lives in `benchmark/`. It tests text-generation models on a consistent prompt and sends results to the backend (`POST /api/benchmarks`).

**Scripts:**

| Script | Description |
|---|---|
| `benchmark/run.js` | Standard benchmark: coding, general, project, speed tasks. `--mode quick/standard --model NAME` |
| `benchmark/full-suite-test.cjs` | Quick one-prompt test across all text models. Sends results to backend |
| `benchmark/config.js` | `OLLAMA_BASE`, `BACKEND_BASE`, timeouts |
| `benchmark/send.js` | Shared backend upload helper for benchmark results |

**Quick full-suite run:**
```bash
cd benchmark
node full-suite-test.cjs
# Tests all 12 models, saves to benchmark/results/, uploads to backend
```

**Run benchmark for a single model:**
```bash
node run.js --model hf.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF:Q4_K_M --mode quick
```

**Backend query:**
```bash
curl "http://localhost:3001/api/benchmarks?mode=full_suite" \
  -H "Authorization: Bearer <token>"
```

**Local reports:** `benchmark/results/full-suite-*.json`

### Benchmark Agent (Dashboard-Triggered Runs)

The **benchmark agent** (`benchmark/agent.js`) runs as a launchd service on each machine with Ollama. It polls the backend every 30s for pending benchmark triggers and automatically executes `benchmark/run.js` when a run is requested from the dashboard.

**Architecture:**
```
Dashboard (Frontend)
  └─ "Quick Run" / "Standard" Button für jede Maschine
     → POST /api/benchmarks/request-run

Backend (oracle-vm)
  ├─ benchmark_triggers Tabelle (pending → running → done/failed)
  ├─ POST /api/benchmarks/request-run       — Trigger anlegen (Dashboard)
  ├─ GET  /api/benchmarks/pending-run       — Polling (Agent)
  ├─ POST /api/benchmarks/claim-run/:id     — Claim (Agent)
  ├─ POST /api/benchmarks/complete-run/:id  — Done/Failed (Agent)
  ├─ GET  /api/benchmarks/machines          — Maschinen-Liste
  └─ GET  /api/benchmarks/triggers          — Trigger-Verlauf

Agent (läuft auf jeder Maschine)
  ├─ benchmark/agent.js — pollt alle 30s
  ├─ Bei pending trigger: claim → run.js ausführen → complete
  └─ launchd: scripts/com.ki-tracker.benchmark-agent.plist
```

**Installation auf einer Maschine:**
```bash
# 1. Repo auf die Maschine kopieren (per rsync oder git clone)
# 2. Plist kopieren und Agent-Pfad (agent.js) anpassen
cp scripts/com.ki-tracker.benchmark-agent.plist ~/Library/LaunchAgents/

# 3. API-Token als Datei ablegen (wird NICHT mehr in der Plist gespeichert)
mkdir -p ~/.config && printf '%s\n' '<API-Token aus Settings → API Token>' > ~/.config/ki-tracker-token
chmod 600 ~/.config/ki-tracker-token

# 4. Agent laden
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ki-tracker.benchmark-agent.plist

# 5. Prüfen
launchctl list | grep benchmark-agent
tail -f /tmp/benchmark-agent.log
```

**Aktuell eingerichtete Maschinen (Stand Juli 2026):**

| Maschine | Hostname | CPU | Agent |
|---|---|---|---|
| **M3 Max MacBook Pro** | `m3macbookharald.fritz.box` | Apple M3 Max | ✅ launchd |
| **Mac mini M4 Pro** | `MinivonHarald2.fritz.box` | Apple M4 Pro | ✅ launchd |
| **Mac Studio M2 Max** | `macstudiomichael.fritz.box` | Apple M2 Max | ✅ launchd |
| **Oracle VM** | `oracle-wolfinisoftware` | Ampere Neoverse-N1 (ARM) | ✅ systemd |

### Deploy a fresh build (oracle-vm)

**⚠️ `git push` allein updated NICHT die Production!** Nach jedem Merge auf main muss explizit deployed werden.

```bash
# From the project root

# 1. Frontend build + sync
cd frontend && npm run build
rsync -avz dist/ oracle-vm:/tmp/tracker-frontend-dist/
ssh oracle-vm 'sudo rsync -a --chown=root:root --chmod=D755,F644 --exclude=index.html /tmp/tracker-frontend-dist/ /opt/ki-usage-tracker-frontend/dist/ && sudo install -o root -g root -m 644 /tmp/tracker-frontend-dist/index.html /opt/ki-usage-tracker-frontend/dist/index.html && sudo restorecon -RF /opt/ki-usage-tracker-frontend/dist'

# 2. Backend build + in Docker-Container kopieren
cd ../backend && npm run build
rsync -avz --delete dist/ oracle-vm:/tmp/backend-dist/
ssh oracle-vm 'docker cp /tmp/backend-dist/. ki-usage-tracker:/app/dist/ && docker restart ki-usage-tracker'
```

**Nach Deploy:** Hard Refresh (Cmd+Shift+R) im Browser nötig (alter `index.html`-Cache).

**Verifikation:**
```bash
# Backend healthy?
curl -s https://ki-usage-tracker.wolfinisoftware.de/api/health
# → {"status":"ok"}

# ChatGPT Plus-Preis korrekt?
curl -s https://ki-usage-tracker.wolfinisoftware.de/api/usage/summary   -H "Authorization: Bearer <token>" | grep plan_cost_eur
# → 18.5

# Benchmark-Tab im Build?
ssh oracle-vm 'grep -c "Lade Benchmark" /opt/ki-usage-tracker-frontend/dist/assets/index-*.js'
# → ≥1
```


### Monitoring (live on the maintainer's VPS)

- `/usr/local/bin/claudetracker-healthcheck.sh` — cron every 5 minutes, fires an email after 3 consecutive `/health` failures, resets the streak on recovery.
- `/usr/local/bin/claudetracker-notify.sh` — wraps `sendmail`, rate-limits to 1 mail/h per alert key, always logs to journal.
- `claudetracker-onfailure.service` — systemd `OnFailure=` hook that fires when the backend exhausts its 5-restarts-in-10-min budget.
- Mail relay: Postfix → Ionos SMTP → recipient inbox. Tested and live.

See [docs/superpowers/specs/2026-04-29-console-api-tracking-design.md](./docs/superpowers/specs/2026-04-29-console-api-tracking-design.md) for the scraping architecture rationale and [docs/superpowers/specs/2026-04-29-multi-user-auth-design.md](./docs/superpowers/specs/2026-04-29-multi-user-auth-design.md) for the multi-user auth design decisions.

### Obsidian WebDAV (geräteübergreifendes Gedächtnis)

Neben dem Tracker läuft auf demselben Oracle VM ein WebDAV-Endpunkt für Obsidian-Vault-Sync:

| Was | Wert |
|---|---|
| Subdomain | `obsidian.wolfinisoftware.de` |
| Vault-Verzeichnis | `/opt/obsidian-vaults/ai-provider-memory/` |
| Apache Config | `/etc/httpd/conf.d/obsidian-dav.conf` |
| SSL-Cert | `/etc/letsencrypt/live/obsidian.wolfinisoftware.de/` |
| Credentials | In Claude Code Memory (siehe AGENTS.md §6.1) |

**Obsidian-Plugin:** Remotely Save → WebDAV → `https://obsidian.wolfinisoftware.de`, Remote Base Dir: `ai-provider-memory`.

**Claude Memory Mirror:** Post-commit Hook in `~/.claude/projects/.../memory/` spiegelt alle `.md`-Dateien automatisch nach `~/ObsidianVaults/ai-provider-memory/claude-memory/`.

**SELinux:** Vault-Verzeichnis braucht `httpd_sys_rw_content_t` — bei neuem Verzeichnis: `sudo semanage fcontext -a -t httpd_sys_rw_content_t '/opt/obsidian-vaults(/.*)?'` + `restorecon -Rv`.

---

## Container deployment (production)

Der Production-Backend läuft auf der **oracle-vm** als Docker-Container (`ki-usage-tracker`), basierend auf dem Image `localhost/ki-usage-tracker:latest`. Der Frontend-Build wird statisch via Apache aus `/opt/ki-usage-tracker-frontend/dist/` ausgeliefert.

**Aktuelle Production-Pfade (oracle-vm):**

| Komponente | Pfad | Beschreibung |
|---|---|---|
| **Docker-Container** | `ki-usage-tracker` | Backend läuft im Container, Dist unter `/app/dist/` |
| **Datenbank** | `/opt/ki-usage-tracker-data/database.sqlite` | Volume-Mount → Container `/app/data/database.sqlite` |
| **Frontend dist** | `/opt/ki-usage-tracker-frontend/dist/` | Apache DocumentRoot |
| **Apache vHost** | `/etc/httpd/conf.d/ki-usage-tracker.wolfinisoftware.de.conf` | ProxyPass `/api/` → `127.0.0.1:3001` |
| **Server-Scraper** | `/opt/ki-usage-tracker/server-scraper/` | Playwright, systemd-Timer `ki-usage-scraper.timer` |

**SQLite connection.** A dedicated worker opens the existing database at `DATABASE_PATH` and applies `journal_mode=WAL`, `busy_timeout=10000`, `synchronous=NORMAL`, and `foreign_keys=ON`. The async query helpers keep the HTTP event loop available while SQLite waits for a competing writer. At startup, look for `[db] journal_mode=wal busy_timeout=10000 synchronous=NORMAL`. Benchmark result batches are saved as a single transaction.

**Deploy ohne Repo-Drift (Hotfix-Pfad, 2026-09-29):** Auf der VM liegt unter `/opt/ki-usage-tracker/backend/` nur der **kompilierte** `dist/` (kein `src/`, kein `Dockerfile`) — ein „echter" Rebuild würde also die gesamte Drift zwischen Repo-`main` und dem laufenden Image (Juni) mitdeployen. Für einen gezielten Fix deshalb:

```bash
# 1. laufende Datei herausziehen, patchen, Derivat-Image bauen (nur diese Datei neu)
docker cp ki-usage-tracker:/app/dist/<pfad>.js /tmp/fix/<datei>.js
# … patchen …
docker tag localhost/ki-usage-tracker:latest localhost/ki-usage-tracker:pre-<fix>-<datum>
printf 'FROM localhost/ki-usage-tracker:latest\nCOPY <datei>.js /app/dist/<pfad>.js\n' > /tmp/fix/Dockerfile
docker build -t localhost/ki-usage-tracker:latest /tmp/fix
docker cp /tmp/fix/<datei>.js ki-usage-tracker:/app/dist/<pfad>.js   # greift schon bei `docker restart`
docker restart ki-usage-tracker
```

Rollback: `docker tag localhost/ki-usage-tracker:pre-<fix>-<datum> localhost/ki-usage-tracker:latest` + Container neu erstellen. Die Repo-Quelle wird parallel gefixt, damit der nächste echte Build den Zustand reproduziert.

**Docker-Kommandos:**
```bash
# Container-Status
ssh oracle-vm 'docker ps --filter name=ki-usage-tracker'

# Logs
ssh oracle-vm 'docker logs ki-usage-tracker --tail 50'

# Restart
ssh oracle-vm 'docker restart ki-usage-tracker'

# Backend-Dist updaten
cd backend && npm run build
rsync -avz --delete dist/ oracle-vm:/tmp/backend-dist/
ssh oracle-vm 'docker cp /tmp/backend-dist/. ki-usage-tracker:/app/dist/ && docker restart ki-usage-tracker'
```


---

## 🏗️ Project Structure

```
Claude-KI-Usage-Tracker/
├── backend/
│   ├── src/
│   │   ├── server.ts                       # Express entry, cron scheduling
│   │   ├── app.ts                          # createApp() with allowlist CORS
│   │   ├── controllers/
│   │   │   ├── usageController.ts          # /usage/* — track, summary,
│   │   │   │                               #   models, history, console/keys,
│   │   │   │                               #   spending-total
│   │   │   ├── pricingController.ts        # /pricing/* — models + plans CRUD
│   │   │   └── modelRecommendationController.ts
│   │   ├── routes/                         # Route definitions + validators
│   │   ├── services/
│   │   │   ├── pricingService.ts           # Daily LiteLLM model-price sync
│   │   │   ├── planPricingService.ts       # Plan-Abo CRUD + daily refresh stub
│   │   │   ├── exchangeRateService.ts      # Frankfurter USD→EUR daily fetch
│   │   │   └── modelRecommendationService.ts
│   │   ├── middleware/                     # Validators, error handler
│   │   ├── database/sqlite.ts              # initDatabase(), addMissingColumns()
│   │   └── types/                          # TypeScript interfaces
│   └── dist/                               # Compiled JS (npm run build)
│
├── frontend/
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Dashboard.tsx               # Tab shell
│   │   │   ├── Settings.tsx                # Plan + Model pricing tables
│   │   │   └── RecommendationsPage.tsx     # Insights + ModelSuggester
│   │   ├── components/
│   │   │   ├── OverviewTab.tsx             # Status cards + forecast + trend
│   │   │   ├── ModelsTab.tsx               # Per-key detail
│   │   │   ├── CombinedCostTab.tsx         # Month + all-time + per-key
│   │   │   ├── ApiKeysDetailTable.tsx      # Shared per-key table
│   │   │   ├── PlanPricingTable.tsx        # Editable plan-Abo grid
│   │   │   ├── InsightsBlock.tsx           # Live recommendations
│   │   │   └── ...                         # Pricing, ModelSuggester, etc.
│   │   ├── services/api.ts                 # Typed API client
│   │   └── types/api.ts                    # Shared API types
│   ├── .env.production                     # VITE_API_URL=/claudetracker
│   └── vite.config.ts                      # base: '/claudetracker/' in prod
│
├── extension/                               # ⭐ Chrome MV3 (Original)
│   ├── manifest.json                       # MV3, host permissions for all
│   │                                       #   five sync targets
│   ├── background.js                       # Orchestrator: syncAll(), alarms,
│   │                                       #   message router, authFetch
│   ├── background-utils.js                 # waitForTabReady, sleep helpers
│   ├── background-scraper-claude.js        # claude.ai usage scraper
│   ├── background-scraper-console.js       # Anthropic Console / platform.claude.com
│   │                                       #   keys scraper + workspace discovery
│   ├── background-scraper-claude-code.js   # Claude Code keys + LOC scraper
│   ├── background-scraper-opencode.js      # OpenCode Go quota scraper
│   ├── background-scraper-zai.js           # z.ai GLM Coding Plan scraper
│   ├── content.js                          # DOM scrape helpers (claude.ai)
│   └── popup.html / popup.js               # Stats + connection settings
│
├── extension-edge/                          # ✅ Edge MV3 (Chrome fork)
│   └── manifest.json (+ browser_specific_settings.edge)
│
├── extension-opera/                         # ✅ Opera MV3 (Chrome fork)
│   └── manifest.json (+ browser_specific_settings.opera)
│
├── extension-firefox/                       # ✅ Firefox MV2 (WebExtensions)
│   ├── manifest.json                       # MV2, background.scripts
│   ├── browser-compat.js                   # tabs.executeScript Bridge
│   ├── background.js                       # Adaptiert (kein importScripts)
│   ├── popup.html, popup.js
│   └── README.md
│
├── extension-palemoon/                      # 🔶 Pale Moon (XUL/XPCOM)
│   ├── install.rdf                         # RDF/XML Install-Manifest
│   ├── bootstrap.js                        # startup/shutdown/install/uninstall
│   ├── chrome.manifest                     # chrome:// Registration
│   ├── content/popup.xul                   # XUL-Fenster
│   ├── content/popup.js                    # XPCOM-Logik
│   ├── defaults/preferences/prefs.js       # Default-Preferences
│   └── README.md
│
├── docs/superpowers/specs/                 # Architecture decision records
│   ├── 2026-04-29-data-quality-insights-design.md     # ABANDONED
│   ├── 2026-04-29-console-api-tracking-design.md      # Plan B (current)
│   └── 2026-04-29-multi-user-auth-design.md           # Multi-user auth design
│
├── benchmark/
│   ├── run.js                              # Ollama Benchmark Suite (coding/general/project/speed)
│   ├── agent.js                            # Polling-Agent für Dashboard-Trigger
│   ├── config.js                           # OLLAMA_BASE, BACKEND_BASE, Timeouts
│   ├── send.js                             # Ergebnis-Upload Helper
│   ├── full-suite-test.cjs                  # Quick-Test über alle Modelle
│   ├── tasks/                              # Aufgabenkataloge (coding.js, general.js, …)
│   └── reporters/                          # Report-Formatter (terminal, json, html, markdown)
├── scripts/
│   └── com.ki-tracker.benchmark-agent.plist  # launchd plist für Benchmark-Agent
├── start.sh / stop.sh / status.sh          # Dev lifecycle (worktree-aware)
└── database.sqlite                         # Auto-created on first run
```

---

## 🔌 API Endpoints

### Usage tracking
- `POST /api/usage/track` — log a tracking record (used by the extension's syncs).
- `GET /api/usage/summary?period=day|week|month` — combined headline numbers + per-source breakdown + EUR-equivalent of the API USD figure + the exchange rate used.
- `GET /api/usage/models` — per-model token breakdown. Filters out the three synthetic sync sources (`claude_official_sync`, `anthropic_console_sync`, `claude_code_sync`) since they don't carry per-message tokens.
- `GET /api/usage/history?limit=500&offset=0` — recent usage records.
- `GET /api/usage/console/keys` — latest snapshot per key from both `platform.claude.com/settings/keys` and `platform.claude.com/claude-code`. Single response, source-tagged.
- `GET /api/usage/spending-total` — all-time totals per month, plus grand total in EUR using the latest stored exchange rate.

### Pricing management
- `GET /api/pricing` — model token pricing.
- `PUT /api/pricing/:model` — manual override; flips `source='manual'`.
- `POST /api/pricing/:model/confirm` — confirm an auto-detected `pending_confirmation` row.
- `GET /api/pricing/plans` — claude.ai plan subscription pricing.
- `PUT /api/pricing/plans/:name` — override a plan's monthly EUR.
- `POST /api/pricing/plans/refresh` — manual trigger for the (currently no-op) upstream scrape.

### Model recommendations
- `POST /api/recommend` — model recommendation for a free-text task description.
- `GET /api/recommend/analysis/models?period=…` — historical model statistics.
- `GET /api/recommend/analysis/opportunities?period=…` — legacy cost-optimization endpoint. Returns empty when no per-message data is available (the common case with the current scraping setup).

### Benchmarks
- `POST /api/benchmarks` — submit benchmark results (run.js / agent → backend).
- `GET /api/benchmarks?model=&machine=&mode=&limit=` — list benchmark results.
- `GET /api/benchmarks/machines` — list known machines.
- `POST /api/benchmarks/request-run` — request a benchmark run on a machine (from dashboard).
- `GET /api/benchmarks/pending-run?machine=` — poll for pending runs (agent).
- `POST /api/benchmarks/claim-run/:id` — claim a trigger (agent marks as running).
- `POST /api/benchmarks/complete-run/:id` — report completion (agent marks done/failed).
- `GET /api/benchmarks/triggers?limit=` — list recent trigger requests.

### System
- `GET /health` — backend liveness check (no auth required, used by the VPS health-check cron).

---

## 🔐 Authentication

### Local dev
None by default. Backend listens on `localhost:3000`, frontend on `localhost:5173`, extension talks to `http://localhost:3000/api`. Leave the popup's API Token field empty.

### VPS (production)
Magic-link auth at the application layer. Users sign in with their email address; the backend sends a single-use token link valid for 15 minutes. On success a 30-day rolling session cookie (`cut_session`) is set. The browser extension authenticates via a per-user **Bearer API token** (`Authorization: Bearer <token>`) obtained from Settings → API Token. No Basic-Auth credentials are required.

The Apache `.htpasswd-claudetracker` file remains on the VPS as an optional extra layer but the app no longer depends on it — removing it does not break anything.

---

## 🌍 Configuration

### Backend (`backend/.env`)
```env
PORT=3000                                       # 3001 on the VPS
DATABASE_PATH=./database.sqlite                 # absolute path on VPS
NODE_ENV=development                            # production on VPS
CORS_ALLOWED_ORIGINS=https://wolfinisoftware.de # comma-separated extras

# Auth (required on VPS; sensible defaults for local dev shown)
VERIFY_BASE_URL=https://your-domain/claudetracker/auth/verify
                                                # full URL the magic-link points to
MAIL_FROM=KI Usage Tracker <noreply@your-domain>
                                                # From: address for magic-link emails
SMTP_HOST=localhost                             # SMTP relay host (default: localhost)
SMTP_PORT=25                                    # SMTP port (default: 25)
COOKIE_PATH=/claudetracker/                     # cookie path; set to / for local dev
```

> **Mail deliverability**: ensure the sender domain has valid SPF, DKIM, and DMARC records so magic-link emails are not rejected by recipients' mail providers.

### Frontend
- `frontend/.env` (dev): `VITE_API_URL=http://localhost:3000`
- `frontend/.env.production` (prod build): `VITE_API_URL=/claudetracker` so the bundle issues same-origin requests.

### Extension
All connection settings live in `chrome.storage.local` and are configured through the popup's "⚙️ Verbindung" panel. No environment variables to bake in at build time. Reset clears the stored Backend URL and API token.

---

## 🧩 Browser-Kompatibilität

| Browser | Codebasis | Extension-API | Verzeichnis | Änderungsaufwand |
|---|---|---|---|---|
| **Chrome** | Chromium | WebExt MV3 | `extension/` | ⭐ Original |
| **Edge** | Chromium | WebExt MV3 | `extension-edge/` | 🟢 Minimal (manifest) |
| **Opera** | Chromium | WebExt MV3 | `extension-opera/` | 🟢 Minimal (manifest) |
| **Firefox** | Quantum Gecko | WebExt MV2 | `extension-firefox/` | 🟡 ~130 Zeilen |
| **Waterfox/Floorp/LibreWolf** | Quantum Gecko | WebExt MV2 | `extension-firefox/` | 🟡 Selbe Variante |
| **Pale Moon** | Goanna (UXP) | XUL/XPCOM | `extension-palemoon/` | 🔴 Neuentwicklung ~450 Z. |

Siehe `extension-*/README.md` für Details.

## 🔧 Code Quality

A systematic code review was performed in May 2026, fixing the following issues:

| Category | Changes |
|---|---|
| **XSS mitigation misuse** | Removed `express-validator` `.escape()` from all 6 validator chains — it was corrupting model names by HTML-encoding data before storage. React auto-escapes all output, making this both harmful and redundant. |
| **Dynamic imports in hot paths** | Replaced 4 `await import(...)` calls inside route handlers with static top-level imports (`planPricingService`, `exchangeRateService`). |
| **React remounts** | Extracted `NavBar` from inside `App` component to module level — defining components inside other components creates new function identities on every render, causing React to unmount/remount all DOM elements. |
| **Unhandled rejections** | Added `.catch()` handlers to fire-and-forget Promise chains in `server.ts` (cron ticks and startup invocations). |
| **Type safety** | Removed 5 `as any` type assertions from `usageController.ts` error responses. Added `error` field to `UsageTrackResponse` type. Introduced typed interfaces for all query results. |
| **NaN/Infinity display** | Added `isFinite()` guard to `formatEur()` / `formatUsd()` in the extension popup to avoid rendering "NaN €" / "$NaN". |

---

## 🐛 Troubleshooting

| Issue | Solution |
|---|---|
| Port 3000 already in use | Run `./stop.sh` (kills both port-bound and stale backend watcher/vite processes), then `./start.sh`. |
| Multiple backend watcher zombies | `./status.sh` shows them; `./stop.sh` cleans them up. |
| "No data" in dashboard | Trigger a sync manually from the extension popup or the service-worker console. Check `chrome://extensions` → service worker for errors. |
| ❌ Claude.ai sync error | Make sure you are **logged into claude.ai** in the browser. If a new tab is needed, the scraper opens one as an active tab — Cloudflare blocks hidden/background tabs. Check the service-worker console for `[autoSync] executeScript fehlgeschlagen, Tab-URL:` to see where the tab actually landed. |
| SQLite native binding fails to load | Run `npm ci` inside the target container on its own architecture, then check the `[db]` startup log. Use glibc 2.34 or newer with the bundled Linux glibc binary. |
| 401 on every API call | Extension popup → "⚙️ Verbindung" → paste the API Token from Settings → API Token and Save. The extension authenticates with `Authorization: Bearer <token>`; it does not share cookies with the browser. |
| Frontend shows port 3000 in error message | Stale build — re-run `npm run build` and Cmd+Shift+R in the browser to bust the bundle cache. |
| Models tab shows 0,00 across the board | Expected. The three scrape sources don't carry per-message tokens; the per-key table below shows the real numbers. |
| All-time spending only shows current month | The history-retention change keeps one snapshot per UTC day, so older months only appear once they actually have data. |

---

## 🧪 Testing

```bash
# Backend (Jest + ts-jest)
cd backend && npm test

# Frontend (Vitest)
cd frontend && npm test
```

Backend dev runtime uses `tsx` (no compile step in dev). Production: `npm run build && npm start` builds to `dist/` and serves the compiled output.

---

## 👥 Multi-User Architecture

The hosted instance supports multiple independent users sharing a single deployment without any data leaking between them.

| Concern | How it works |
|---|---|
| **Data isolation** | Every `usage_records` and `model_analysis` row carries a `user_id` foreign key. All queries in controllers are scoped to `req.user.id`; there is no admin view that reads another user's usage data. |
| **Auth flow** | Passwordless magic-link. `POST /api/auth/request` → email with a single-use token → `GET /api/auth/verify?token=…` sets a 30-day rolling `cut_session` cookie. |
| **API tokens** | One active token per user (enforced by a partial UNIQUE index). Generated and revoked from Settings → API Token. The extension sends `Authorization: Bearer <token>`. |
| **Admin role** | The `is_admin` flag unlocks `/admin/*` routes for user management (list users, deactivate). Admins cannot read other users' usage data — the privacy boundary is at the controller layer, not just the route guard. |
| **Database** | Single SQLite file; no separate schema per user. Additive migrations keep the schema forward-compatible. |

---

## 🤝 Contributing

This is a personal project but the patterns are reusable. If you fork:

1. Create a branch: `git checkout -b feature/your-feature`.
2. Test: `cd backend && npm test && cd ../frontend && npm test`.
3. Type-check: `cd backend && npm run type-check`.
4. Commit; push.

The architectural decision records in `docs/superpowers/specs/` document why the project pivoted from per-message Haiku categorization (Plan A, abandoned) to multi-source page scraping (Plan B, current). Reading those before non-trivial changes saves the next person a lot of confusion.

---

## 📝 License

GNU AGPL v3.0 — see [LICENSE](./LICENSE).

---

**Last Updated**: July 2026 (Phase 8 — Benchmark-Agent, Oracle VM, Pale Moon Update, URL-Migration)
**Maintained by**: Harald Weiss
**Repository**: [GitHub](https://github.com/haraldweiss/Claude-KI-Usage-Tracker)

## Mitwirken

Pull-Requests sind willkommen. Bitte einmal kurz [`CONTRIBUTING.md`](CONTRIBUTING.md)
lesen — wir nutzen das Developer Certificate of Origin (DCO), Commits müssen
also mit `git commit -s` signiert werden.

## Lizenz

Veröffentlicht unter der [GNU AGPL v3.0](LICENSE) — © 2026 Harald Weiss.

Die AGPL stellt sicher, dass auch netzbasierte Bereitstellungen den Quellcode
ihrer Modifikationen weitergeben müssen. Ideen und Konzepte sind durch keine
Lizenz schützbar.

### ChatGPT quota accuracy

The extension reads current remaining quota from `https://chatgpt.com/settings/usage?tab=overview`. Historical Analytics percentages are not current quota. The dashboard shows the **used** share (`100 − remaining`) of the shared agentic plan limits; ordinary Chat conversations are excluded. Percentages use at most one decimal, and the card follows the configured Plus/Pro plan.

After updating, reload the unpacked extension and run a fresh protected-source sync. Old incorrectly scraped snapshots remain visible until replaced by a successful sync. OpenRouter's rolling 30-day spend is carried into the forecast unchanged and explicitly labelled; it is not extrapolated as month-to-date spend.

The hourly server Codex scraper also reads Usage Overview and uses the same parser as the extension. Deploy both `server-scraper/src/scrapers/codex.ts` and `usage-parser-codex.cjs` together. The build script copies the parser into `dist/scrapers` for compiled deployments.


## Community and maintenance

[Security policy](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Dependency updates](.github/dependabot.yml).

Frontend tests use Vitest and `@vitest/ui` on the same release line. Version
4.1.12 includes the `@vitest/mocker` security fixes; update both packages and the
lockfile together. A Vitest 5 migration also needs compatible jest-dom matcher
types, so upgrading only the test runner is insufficient.

The backend pins undici to the patched 8.x release line. Use the Node versions
above and run tests, type-checks, lint and builds before accepting dependency
updates. The scraper still uses TypeScript 5 because its browser-evaluation
checks need the runtime compiler API that TypeScript 7 removes.


### Dependency compatibility (3 November 2026)

The frontend uses paired React/React DOM 19 and Vitest/UI 5. Recharts 3.10.1 is tested with React 19 and a matching react-is19 override; update it together with React. A real-chart regression checks direct and Fragment children because chart mocks cannot detect this incompatibility. Keep frontend ESLint on 9 while eslint-plugin-react lacks ESLint 10 support. Backend and scraper TypeScript remain 5.9.3 pending compiler/test-tool migration. Unused direct Babel presets have been removed; Jest retains its supported transitive Babel 7 dependencies. The frontend TypeScript config loads the jest-dom Vitest entrypoint explicitly.

The follow-redirects advisory is patched. As of 17 November, the frontend production audit is clean; backend production dependencies have 5 propagated high findings from the unpatched picomatch advisory. Full development audits still report minimatch in legacy lint/packaging consumers and unpatched deepmerge in backend Jest configuration. Scoped modern minimatch/glob overrides are tested; forcing minimatch 11 into consumers that call the old default function would break them. See AGENTS.md's 3 November handoff for exact limits and verification.

### Dependency security maintenance (1 December 2026)

Keep the frontend React Router override on the patched 8.x branch (currently 8.5.3;
the December advisories require at least 8.5.1) and regenerate its lockfile when
changing the pin. The backend's scoped modern-glob override starts at 14.0.6;
the refreshed lockfile resolves 14.0.7 without downgrading Jest. Frontend ESLint
and `@eslint/js` major updates are held together in Dependabot until
`eslint-plugin-react` supports ESLint 10; compatible updates continue normally.

### Dependabot maintenance (10 November 2026)

Reviewed checkout 7.0.1, backend Helmet type definitions 4.0.0 and frontend jsdom
31.0.0 updates pass their exact-head and combined-main CI. Frontend TypeScript 7 now runs through the explicit `typescript-native` npm
alias. Canonical TypeScript 6 remains installed for typescript-eslint's classic
compiler API and supported peer range; `npm run build` includes the TypeScript 7
check. Use `npm run type-check` rather than bare `npx tsc` in the frontend, where
both compiler packages export a `tsc` binary. Unused backend Babel presets have
been removed; ts-jest remains the actual test transform. Recharts 3 is migrated in PR #106;
the tooltip now uses `labelStyle`, and real chart rendering is verified.

The November ruleset repair and subsequent observed Dependabot rebases are
recorded in [AGENTS.md](AGENTS.md#2026-11-10--dependabot-pr-review-and-nested-branch-rebase-repair).

### Branch protection and Dependabot

Verified 29 December 2026: the default branch is `main`.
[Ruleset 16651604](https://github.com/haraldweiss/Claude-KI-Usage-Tracker/rules/16651604)
is active with deletion and force-push (`non_fast_forward`) protection. It targets
all branches (`~ALL`) except `refs/heads/dependabot/**/*`, including nested
Dependabot branch names. `main`, ordinary feature branches and names such as
`dependabot-lookalike/...` remain covered. This is a branch-name exclusion;
there are no bypass actors or separate classic protection on `main`.

[Dependabot configuration](.github/dependabot.yml) schedules weekly npm updates
for the backend, frontend and server scraper, plus GitHub Actions updates.
It omits `rebase-strategy`, retaining automatic rebasing; the narrow exclusion
allows those branch rewrites without disabling the ruleset. The December check
verified configuration and effective branch rules, without triggering a live rebase.

### Coding-agent credential safety (2026-11-09)

Local Claude permission rules and saved agent transcripts may contain literal
credentials. Keep them outside Git; shared `.claude/settings.json` must use
variable references rather than secrets. `Secret safety` CI rejects tracked local
agent state and scans introduced commits with Gitleaks, including documentation,
example files, and password-bearing commands. Existing history was audited
separately; this CI job is not a claim that historical credentials are safe.
If a credential was committed, revoke or rotate it before considering the leak
resolved. Do not print secret values in scan logs, reviews, or handoffs.

`backend/start.sh` requires `SECRETS_KEY` in the process environment and never
overrides it. Load the existing 32-byte base64 key from the protected deployment
environment. Generate a random key only for a new, empty installation; replacing
a key for an existing database requires re-encrypting `service_token_enc` first.
The previously published startup key was rotated on 2026-11-09 with the stored
credential preserved. Public Git history still contains the retired value.

### Native daily dependency deployment (2026-11-16)

Oracle runs reviewed dependency deployments daily at **06:40 Europe/Berlin**, independently of the Mac; hourly GitHub inventory/compatible merges remain active for all repositories. Initially this repository's **frontend npm manifests/lockfile only** are eligible. Backend, scraper, extension, source changes and major/tooling migrations require manual review. The public frontend parent/tree is now **root:root**, directories0755/files0644, so manual deploys stage via /tmp and publish with sudo (commands above); preserve old assets and take a rollback copy before changing the entry. The native job rejects symlinks, conflicting asset paths and failed CI, relabels before publishing, and verifies public HTML/assets.

Source4aade934 was manually rebuilt/deployed: frontend126 tests/type-check/lint/build; backend native ARM64 Docker build and isolated health canary; exact pre-start environment/mount/network/limit contract MATCH. Both public page and health200, container healthy/0restarts, SQLite WAL/busy_timeout retained. Old container ki-usage-tracker-before-20261116 is stopped/restart=no; protected rollback evidence is in /root/dependabot-deploy-20261116/. See [native runbook](https://github.com/haraldweiss/wolfini_de_web/blob/main/docs/daily-dependabot-maintenance.md).


Dependency maintenance (17 November 2026): frontend strict type checking uses
TypeScript 7.0.2 via `npm run type-check`; ESLint uses its supported TypeScript
6.0.3 API independently. No peer dependency bypass is needed. The removed
`baseUrl` option is replaced by relative path mapping targets. Full development
audits may report picomatch GHSA-fc5q-39xc-vjpf (all releases through 4.0.7,
no published patch); do not apply incompatible major overrides or npm audit's
suggested toolchain downgrades. Frontend production audit is clean; backend production audit reports 5 propagated high findings from that same picomatch advisory.

Dependency maintenance: [2 December 2026 candidate evidence](docs/security-maintenance-2026-12-02.md).


### Dependency maintenance — 15 December 2026

Source `65095b7`: backend, frontend and Playwright scraper regenerated and verified. Deployment evidence and rollback paths are in the dated AGENTS.md handoff and [cross-project report](https://github.com/haraldweiss/wolfini_de_web/blob/main/docs/security-review-2026-12-15.md).


### Agent instruction review — 17 December 2026

The [agent handoff record](AGENTS.md) retains operational history, including
unresolved work. Its June 2 workspace-discovery source links now use immutable
GitHub commit permalinks. This documentation repair requires no application or
extension rebuild.


Scraper dependency maintenance (2026-12-22): TypeScript 7.1.2 compiles the
server scraper. Its AST-based regression tests retain the TypeScript 5.9 API
through the development-only `typescript-api` alias; keep both compiler roles
when installing dependencies. Existing frontend/backend lint compatibility
bounds remain. See [the maintenance report](https://github.com/haraldweiss/wolfini_de_web/blob/main/docs/security-maintenance-2026-12-22.md).


Compiler tooling (2026-12-22): backend/frontend builds and type checks use native
TypeScript7.1.2 explicitly. ESLint/ts-jest use the supported TypeScript6 API via
`typescript: npm:@typescript/typescript6`; keep both packages. Use npm scripts
instead of bare tsc. Backend resolution is bundler with unchanged ES2020 ESM
output. [Migration and regeneration evidence](https://github.com/haraldweiss/wolfini_de_web/blob/main/docs/dependency-unblock-2026-12-22.md).
