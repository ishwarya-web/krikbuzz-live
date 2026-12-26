# Krikbuzz Live

A real-time cricket match center built with **React**, **Node.js / Express**, **PostgreSQL (Neon)**, **Redis (Upstash)**, **WebSockets (`ws`)**, and **Google Gemini (`@google/genai`)**.

Designed as a **mobile-first scoreboard app** with a flip-plate score header, sticky 5-tab bottom navigation (`Match`, `Predict`, `Chat`, `Ask`, `Teams`), and a **Settings & Account** bottom sheet. Fans can follow live ball-by-ball updates with sequence-based reconnect catch-up, inspect scorecards and Manhattan runs-per-over charts, explore pitch heat maps and wagon wheels, vote in over-by-over predictions, chat with live moderation, ask grounded match Q&A questions, and switch between English, Hindi, and Telugu. An always-live looping demo match (`id: demo`) runs automatically alongside database-backed matches and the role-gated admin scoring console.

Full-screen celebration pop-ups for 4s, 6s, and wickets (`MatchCanvasFlash`) are **off by default** and can be turned on from **Settings → Alerts**.

---

## Tech Stack

- **Frontend:** React (ES modules / Vite layout), plain CSS with custom properties (dark-by-default light/dark scoreboard theme), raw SVG visualizations, `react-i18next` (`en`, `hi`, `te`), `motion/react`
- **Backend:** Node.js (ES modules), Express `^5.3.0`, `ws` `^8.23.4`, `bcryptjs` `^3.0.3`, `jsonwebtoken` `^9.0.3`
- **Data & Realtime:** PostgreSQL (`pg` `^8.23.1`, Neon), Redis (`redis` `^6.4.0`, Upstash Pub/Sub + snapshot cache)
- **AI:** Google Gemini via `@google/genai` `^3.12.0`
- **Dev & Test Packages:** `nodemon` `^3.1.14`, `vitest` `^5.1.2`, `supertest` `^7.3.2`

---

## Project Structure

```text
.
├── backend/
│   ├── package.json
│   └── src/
│       ├── server.js              # Express app, static dist serving, startup, shutdown
│       ├── db/
│       │   ├── pool.js            # PostgreSQL (Neon) pool
│       │   ├── redis.js           # Redis (Upstash) client
│       │   └── schema.sql         # Core database schema
│       ├── demo/
│       │   └── ballSimulator.js   # Always-live looping simulator (id: demo, 2.5s tick)
│       ├── realtime/
│       │   └── ws.js              # WebSocket server (/ws), Redis Pub/Sub, catch-up
│       └── routes/
│           ├── auth.js            # /api/auth
│           ├── teams.js           # /api/teams
│           ├── players.js         # /api/players
│           ├── demo.js            # /api/matches/demo (mounted before matchesRouter)
│           ├── matches.js         # /api/matches
│           ├── predictions.js     # /api/matches/:id/predictions & leaderboard
│           ├── chat.js            # /api/matches/:id/chat
│           ├── ai.js              # /api/matches/:id/qa & /ask
│           └── admin.js           # /api/admin
├── frontend/
│   ├── index.html                 # Google Fonts (incl. Devanagari/Telugu) + pre-paint theme script
│   └── src/
│       ├── api.js                 # REST fetch wrapper & JWT token helper
│       ├── App.jsx                # Mobile-first shell, tabs, Settings sheet, WS sync
│       ├── index.css              # Light/dark scoreboard theme & layout styles
│       └── components/
│           ├── AdminPanel.jsx     # Role-gated scoring, lineup, field map & match control
│           ├── AuthModal.jsx      # Sign-in / sign-up modal
│           ├── HeatMapPanel.jsx   # 4×5 pitch zone grid & 8-sector SVG wagon wheel
│           ├── MatchCanvasFlash.jsx # Opt-in 4 / 6 / Wicket pop-up overlay
│           ├── NotificationBell.jsx # Alert prefs, history, sound chimes & OS alerts
│           ├── PlayerDrawer.jsx   # Player / team slide-over drawer
│           └── ScorecardPanel.jsx # Innings scorecard & Manhattan SVG chart
├── README.md
└── ARCHITECTURE.md
```

---

## Local Setup

### Prerequisites
- Node.js (LTS recommended) and `npm`
- A PostgreSQL database (e.g., Neon)
- A Redis instance (e.g., Upstash)
- A Google Gemini API key (for match Q&A and over summaries)

### 1. Clone and install dependencies

```bash
git clone <YOUR_REPO_URL>
cd <YOUR_REPO_FOLDER>

# Backend
cd backend
npm install

# Frontend
cd ../frontend
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `backend/.env` and fill in your credentials (see the template below).

### 3. Initialize the database

Run `backend/src/db/schema.sql` against your PostgreSQL database:

```bash
psql "$DATABASE_URL" -f backend/src/db/schema.sql
```

> **Note:** `backend/src/routes/matches.js` also queries the `match_lineups` and `over_field_maps` tables as well as `deliveries.fielder_id`, which are not present in the base `schema.sql`. If provisioning a fresh database, apply any additional migration/seed scripts in `backend/src/db/` (or add those DDL statements) before opening lineup, scorecard, or field-map endpoints on DB-backed matches.

### 4. Run in development

Open two terminals:

```bash
# Terminal 1 — Backend API + WebSocket + Demo Simulator (http://localhost:4000)
cd backend
npm run dev

# Terminal 2 — Frontend dev server
cd frontend
npm run dev
```

When `backend/src/server.js` starts, it verifies PostgreSQL (`SELECT 1`), connects Redis, starts the WebSocket server on `/ws`, loads real teams/players (or falls back to built-in demo XIs), and starts the always-live `demo` ball simulator (`2500ms` per ball).

### 5. Production build (single-server mode)

`server.js` automatically serves `frontend/dist` when present and routes non-`/api`, non-`/ws` GET requests to `index.html`:

```bash
cd frontend
npm run build

cd ../backend
npm start
```

### 6. Health check

```bash
curl http://localhost:4000/api/health
```

Expected response when PostgreSQL and Redis are reachable:

```json
{
  "status": "ok",
  "service": "krikbuzz-live-api",
  "postgres": "connected",
  "redis": "connected",
  "timestamp": "..."
}
```

### 7. Verify the always-live demo match

```bash
# Demo match should appear first with id: "demo" and status: "live"
curl http://localhost:4000/api/matches

# Call twice 3 seconds apart; last_seq should increment each tick
curl "http://localhost:4000/api/matches/demo/deliveries?sinceSeq=0&limit=5"
```

---

## `.env.example`

Save this as `backend/.env.example` (never commit your real `.env`). **Verify the exact variable names** against `pool.js`, `redis.js`, `routes/auth.js`, and `routes/ai.js` — only `PORT` is read directly in `server.js`.

```env
# Server (confirmed in backend/src/server.js)
PORT=4000

# PostgreSQL — Neon (verify exact var name in backend/src/db/pool.js)
DATABASE_URL=postgresql://<USER>:<PASSWORD>@<HOST>/<DB_NAME>?sslmode=require

# Redis — Upstash (verify exact var name in backend/src/db/redis.js)
REDIS_URL=rediss://default:<PASSWORD>@<HOST>:<PORT>

# Authentication JWT (verify exact var name in backend/src/routes/auth.js)
JWT_SECRET=<REPLACE_WITH_LONG_RANDOM_SECRET>

# Google Gemini API (verify exact var name in backend/src/routes/ai.js)
GEMINI_API_KEY=<REPLACE_WITH_GEMINI_API_KEY>
```

---

## Test Logins

> Replace the placeholders below with the actual seeded accounts from your database seed script (or `AuthModal.jsx` demo box) before submitting. Do **not** commit real production passwords.

| Role | Email | Password | Access |
| --- | --- | --- | --- |
| Admin (Scorer) | `<SEEDED_ADMIN_EMAIL>` | `<SEEDED_ADMIN_PASSWORD>` | Full fan features + **Admin** scoring/lineup/moderation tab |
| Fan | `<SEEDED_FAN_EMAIL>` | `<SEEDED_FAN_PASSWORD>` | Live feed, predictions, chat, Q&A, alerts |

*Tip:* You can also register a new `fan` account via `/api/auth` in the Sign-In modal; `users.role` defaults to `'fan'`.

---

## Feature Status

| Feature | Status | Notes |
| --- | --- | --- |
| Mobile-first scoreboard UI | Implemented | Flip-plate score header, sticky 5-tab bottom bar (`Match`, `Predict`, `Chat`, `Ask`, `Teams`), Settings & Account bottom sheet |
| Live ball-by-ball feed (`/ws`) | Implemented | Monotonic `seq` guard, `sinceSeq` catch-up, `Map` deduplication, `Promise.allSettled` loaders, exponential WS backoff with jitter |
| `match_reset` UI clear on demo loop | Implemented | Clears deliveries, over summary, and active flash; resets `lastSeqRef` to `'0'`; refreshes scorecard |
| Always-live demo simulator (`id: demo`) | Implemented | Loops 5-over T20-format matches every `2.5s` in memory; `demo` chat/predictions/Q&A/admin writes are disabled |
| Scorecard & Manhattan SVG chart | Implemented | Innings tabs, batting/bowling tables, extras, DNB, FOW, wicket markers, tooltips, player & team links |
| Heat Map & Wagon Wheel | Implemented | 4×5 pitch zone grid + 8-sector SVG wagon wheel; demo simulator emits matching zones |
| Playing XI & Player/Team Drawer | Implemented | Slide-over modal with Escape/backdrop close, race-condition `cancelled` flag, live SR & Economy |
| Light / Dark Scoreboard Theme | Implemented | Defaults to `dark`, pre-paint `localStorage` script (`krikbuzz_theme`), CSS custom properties |
| Multilingual UI (`en`, `hi`, `te`) | Implemented | `react-i18next` + Devanagari/Telugu font fallbacks |
| Opt-in 4 / 6 / Wicket pop-ups (`MatchCanvasFlash`) | Implemented | **Off by default** (`flashPopups: false` in `krikbuzz_notif_prefs`); toggle on in **Settings → Alerts** |
| Alerts, chimes & browser notifications (`NotificationBell`) | Implemented | Browser OS pop-ups off by default (`enabled: false`); sound chimes and in-app alert history on by default |
| Predictions & Leaderboard | Implemented | DB-backed matches via `/api/matches/:id/predictions` & `/leaderboard` (disabled on `demo`) |
| Moderated Live Chat | Implemented | Holds flagged messages (`held_for_review`), broadcasts `chat_removed` (disabled on `demo`) |
| Grounded Gemini Q&A & Over Summaries | Implemented | `ask_match` / `over_break` modes tagged with `grounded_seq` (disabled on `demo`) |
| Admin Scoring Console | Implemented | Role-gated on `user.role === 'admin'`; disabled on `demo`; creating a match opens it directly via `onMatchCreated` |
| Saved field maps preload on refresh | Planned / Optional | `fieldMaps` initializes to `[]` in `App.jsx` and updates on save |
| Automated test suite (`vitest` / `supertest`) | Planned | Packages installed; `backend/package.json` `test` script is still a placeholder |
| Feed pagination / virtualization past 200 balls | Planned | `deliveries` API caps `limit` at `200` |
| PWA + background Web Push alerts | Planned | Current alerts require an open browser tab |

---

## Scripts

| Directory | Command | What it does |
| --- | --- | --- |
| `backend` | `npm run dev` | Runs `nodemon src/server.js` |
| `backend` | `npm start` | Runs `node src/server.js` |
| `backend` | `npm test` | Placeholder (exits with code 1 until tests are wired to `vitest`) |
| `frontend` | `npm run dev` | Starts frontend dev server *(verify script name in `frontend/package.json`)* |
| `frontend` | `npm run build` | Builds static bundle into `frontend/dist` *(verify script name in `frontend/package.json`)* |

---

## AI Usage Log

Record the AI assistance actually used while building this project (expand with any earlier sessions you ran).

| Date | Tool | Area | What AI Helped With | What Was Verified / Changed Manually |
| --- | --- | --- | --- | --- |
| `<YYYY-MM-DD>` | `<TOOL_NAME>` | Initial app build | `<Add earlier scaffolding, Gemini Q&A, or i18n tasks if applicable>` | `<Review & fill in>` |
| 2026-12-26 | Gemini | Frontend UI | Scoreboard theme and light/dark mode toggle across `index.html`, `index.css`, `App.jsx`, `ScorecardPanel.jsx`, and `PlayerDrawer.jsx` | Review styling in both themes and commit/push changes |
| 2026-12-26 | Gemini | Demo simulator | Designed `ballSimulator.js`, `routes/demo.js`, and integration updates to `ws.js`, `matches.js`, and `server.js` matching `schema.sql` and `HeatMapPanel.jsx` zones | Wire files into repo, test `/api/matches/demo` and `/ws` catch-up locally |
| 2026-12-26 | Gemini | Mobile-first UI & pop-up default | Wired `App.jsx` mobile-first shell, `Promise.allSettled`, WS backoff w/ jitter, `match_reset`, and opt-in `flashPopups: false` default for 4/6/wicket pop-ups | Run `npm run build`, verify toggle in **Settings → Alerts**, and test mobile layout |
| 2026-12-26 | Gemini | Documentation & prep | Drafted and updated `README.md`, `ARCHITECTURE.md`, and interview walkthrough notes | Fill in `.env.example` variable names, test logins, and earlier AI log entries |

---

## License

ISC (per `backend/package.json`) — update if you choose a different license.
