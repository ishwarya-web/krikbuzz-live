# Krikbuzz Live

A real-time cricket match center built with **React (Vite)**, **Node.js / Express**, **PostgreSQL (Neon)**, **Redis (Upstash)**, **WebSockets (`ws`)**, and **Google Gemini (`@google/genai`)**.

Designed as a **mobile-first scoreboard app** with a flip-plate score header, sticky 5-tab bottom navigation (`Match`, `Predict`, `Chat`, `Ask`, `Teams`), and a **Settings & Account** bottom sheet. Fans can follow live ball-by-ball updates with sequence-based reconnect catch-up, inspect scorecards and Manhattan runs-per-over charts, explore pitch heat maps and wagon wheels, vote in over-by-over predictions, chat with live moderation, ask grounded match Q&A questions, and switch between English, Hindi, and Telugu. An always-live looping demo match (`id: demo`) runs automatically alongside database-backed matches and the role-gated admin scoring console.

Full-screen celebration pop-ups for 4s, 6s, and wickets (`MatchCanvasFlash`) are **off by default** and can be turned on from **Settings → Alerts**.

---

## Tech Stack

- **Frontend:** React (ES modules, Vite), plain CSS with custom properties (dark-by-default light/dark scoreboard theme), raw SVG visualizations, `react-i18next` (`en`, `hi`, `te`), `motion/react`
- **Backend:** Node.js (ES modules), Express `^5.3.0`, `ws` `^8.23.4`, `bcryptjs` `^3.0.3`, `jsonwebtoken` `^9.0.3`
- **Data & Realtime:** PostgreSQL (`pg` `^8.23.1`, Neon), Redis (`redis` `^6.4.0`, Upstash Pub/Sub + snapshot cache)
- **AI:** Google Gemini via `@google/genai` `^3.12.0`
- **Dev & Test Packages:** `nodemon` `^3.1.14`, `vitest` `^5.1.2`, `supertest` `^7.3.2`

---

## Project Structure

```text
.
├── backend/
│   ├── .env                       # Local secrets only (gitignored — do not commit)
│   ├── package.json
│   ├── package-lock.json
│   ├── src/
│   │   ├── server.js              # Express app, static dist serving, startup, shutdown
│   │   ├── db/
│   │   │   ├── migrate_xi.js      # Playing XI migration script (verify exact DDL)
│   │   │   ├── pool.js            # PostgreSQL (Neon) pool
│   │   │   ├── redis.js           # Redis (Upstash) client
│   │   │   ├── schema.sql         # Core database schema
│   │   │   └── seed.js            # Database seed script
│   │   ├── demo/
│   │   │   ├── ballSimulator.js   # Always-live looping simulator (id: demo, 2.5s tick)
│   │   │   └── live.js            # Live demo helper module
│   │   ├── middleware/
│   │   │   └── auth.js            # Auth / role middleware
│   │   ├── realtime/
│   │   │   └── ws.js              # WebSocket server (/ws), Redis Pub/Sub, catch-up
│   │   ├── routes/
│   │   │   ├── admin.js           # /api/admin
│   │   │   ├── ai.js              # /api/matches/:id/qa & /ask
│   │   │   ├── auth.js            # /api/auth
│   │   │   ├── chat.js            # /api/matches/:id/chat
│   │   │   ├── demo.js            # /api/matches/demo (mounted before matchesRouter)
│   │   │   ├── matches.js         # /api/matches
│   │   │   ├── players.js         # /api/players
│   │   │   ├── predictions.js     # /api/matches/:id/predictions & leaderboard
│   │   │   ├── scorecard.js       # Scorecard routes
│   │   │   └── teams.js           # /api/teams
│   │   ├── services/
│   │   │   └── ai.js              # Gemini AI service
│   │   └── utils/
│   │       ├── deliveryGuard.js   # Delivery integrity / guard helpers
│   │       └── scoring.js         # Cricket scoring helpers
│   └── test/
│       ├── contract.mjs           # API / WS contract test script
│       └── scoring.test.js        # Scoring unit tests
├── frontend/
│   ├── index.html                 # Google Fonts (incl. Devanagari/Telugu) + pre-paint theme script
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js             # Vite configuration
│   └── src/
│       ├── api.js                 # REST fetch wrapper & JWT token helper
│       ├── App.jsx                # Mobile-first shell, tabs, Settings sheet, WS sync
│       ├── i18n.js                # i18next config (en / hi / te, localStorage + lang sync)
│       ├── index.css              # Light/dark scoreboard theme & layout styles
│       ├── main.jsx               # React entry point
│       ├── locales/
│       │   ├── en.json            # English translations
│       │   ├── hi.json            # Hindi translations
│       │   └── te.json            # Telugu translations
│       └── components/
│           ├── AdminPanel.jsx     # Role-gated scoring, lineup, field map & match control
│           ├── AuthModal.jsx      # Sign-in / sign-up modal
│           ├── FieldMapCorner.jsx # Floating over field-map widget
│           ├── FieldMapEditor.jsx # Admin drag-and-drop field-map editor
│           ├── HeatMapPanel.jsx   # 4×5 pitch zone grid & 8-sector SVG wagon wheel
│           ├── MatchCanvasFlash.jsx # Opt-in 4 / 6 / Wicket pop-up overlay
│           ├── NotificationBell.jsx # Alert prefs, history, sound chimes & OS alerts
│           ├── PlayerDrawer.jsx   # Player / team slide-over drawer
│           ├── PlayingXIIntro.jsx # Playing XI display component
│           └── ScorecardPanel.jsx # Innings scorecard & Manhattan SVG chart
├── .gitignore
├── ARCHITECTURE.md
├── package.json                   # Root workspace / helper scripts
└── README.md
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
git clone [https://github.com/ishwarya-web/krikbuzz-live.git](https://github.com/ishwarya-web/krikbuzz-live.git)
cd krikbuzz-live

# Backend
cd backend
npm install

# Frontend
cd ../frontend
npm install
```

### 2. Configure environment variables

Create `backend/.env` locally (never commit it) using the template below.

### 3. Initialize the database

Run `backend/src/db/schema.sql` against your PostgreSQL database:

```bash
psql "$DATABASE_URL" -f backend/src/db/schema.sql
```

Then run any additional setup scripts in `backend/src/db/`:
- `backend/src/db/migrate_xi.js` — Playing XI migration script *(verify contents before running)*
- `backend/src/db/seed.js` — seeds initial teams/players/accounts *(verify contents before running)*

> **Schema note:** The original `schema.sql` limited `matches.format` to `('T20', 'ODI', 'TEST')` and omitted `deliveries.fielder_id` (plus `match_lineups` and `over_field_maps`, which `routes/matches.js` references). If you updated `schema.sql` to allow `'T10'` and include `deliveries.fielder_id`, remember that `CREATE TABLE IF NOT EXISTS` does **not** alter existing tables—run the corresponding `ALTER TABLE` statements once against your existing Postgres database:
>
> ```sql
> ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_format_check;
> ALTER TABLE matches
>   ADD CONSTRAINT matches_format_check
>   CHECK (format IN ('T20', 'T10', 'ODI', 'TEST'));
>
> ALTER TABLE deliveries
>   ADD COLUMN IF NOT EXISTS fielder_id BIGINT REFERENCES players(id);
> ```

### 4. Run in development

Open two terminals:

```bash
# Terminal 1 — Backend API + WebSocket + Demo Simulator (http://localhost:4000)
cd backend
npm run dev

# Terminal 2 — Frontend Vite dev server
cd frontend
npm run dev
```

When `backend/src/server.js` starts, it verifies PostgreSQL (`SELECT 1`), connects Redis, starts the WebSocket server on `/ws`, loads real teams/players (or falls back to built-in demo XIs), and starts the always-live `demo` ball simulator (`2500ms` per ball).

### 5. Production build (single-server mode)

`backend/src/server.js` automatically serves `frontend/dist` when present and routes non-`/api`, non-`/ws` GET requests to `index.html`:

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

Save this as `backend/.env.example` (never commit your real `backend/.env`). **Verify the exact variable names** against `db/pool.js`, `db/redis.js`, `middleware/auth.js`, `routes/auth.js`, `services/ai.js`, and `routes/ai.js`—only `PORT` is read directly in `server.js`.

```env
# Server
PORT=4000

# PostgreSQL — Neon
# If using sslmode=verify-full, put it directly inside DATABASE_URL instead of a separate env line
DATABASE_URL=postgresql://<USER>:<PASSWORD>@<HOST>/<DB_NAME>?sslmode=require

# Redis — Upstash
REDIS_URL=rediss://default:<PASSWORD>@<HOST>:<PORT>

# Authentication JWT
JWT_SECRET=<REPLACE_WITH_LONG_RANDOM_SECRET>

# Google Gemini API
GEMINI_API_KEY=<REPLACE_WITH_GEMINI_API_KEY>
```

> **Security reminder:** Rotate any `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, or `GEMINI_API_KEY` values if a real `.env` file was ever pushed or shared.

---

## Test Logins

> Replace the placeholders below with the actual seeded accounts from `backend/src/db/seed.js` (or `AuthModal.jsx`) before submitting. Do **not** commit real production passwords.

| Role | Email | Password | Access |
| --- | --- | --- | --- |
| Admin (Scorer) | `<SEEDED_ADMIN_EMAIL>` | `<SEEDED_ADMIN_PASSWORD>` | Full fan features + **Admin** scoring/lineup/field-map/moderation tab |
| Fan | `<SEEDED_FAN_EMAIL>` | `<SEEDED_FAN_PASSWORD>` | Live feed, predictions, chat, Q&A, alerts |

*Tip:* You can also register a new `fan` account via `/api/auth` in the Sign-In modal; `users.role` defaults to `'fan'`.

---

## Feature Status

| Feature | Status | Notes |
| --- | --- | --- |
| Mobile-first scoreboard UI | Implemented | Flip-plate score header, sticky 5-tab bottom bar (`Match`, `Predict`, `Chat`, `Ask`, `Teams`), Settings & Account bottom sheet |
| Initial boot loading guard | Patch provided | `loadingMatches` + `bootError` guard in `App.jsx` prevents brief `"No match selected yet..."` flash while `/api/matches` loads *(verify applied in repo)* |
| Live ball-by-ball feed (`/ws`) | Implemented | Monotonic `seq` guard, `sinceSeq` catch-up, `Map` deduplication, `Promise.allSettled` loaders, exponential WS backoff with jitter |
| `match_reset` UI clear on demo loop | Implemented | Clears deliveries, over summary, and active flash; resets `lastSeqRef` to `'0'`; refreshes scorecard |
| Always-live demo simulator (`id: demo`) | Implemented | Loops 5-over T20-format matches every `2.5s` in memory; `demo` chat/predictions/Q&A/admin writes are disabled |
| Scorecard & Manhattan SVG chart | Implemented | Dedicated `routes/scorecard.js` & `utils/scoring.js` present alongside `ScorecardPanel.jsx` (innings tabs, extras, DNB, FOW, wicket markers) |
| Heat Map & Wagon Wheel | Implemented | 4×5 pitch zone grid + 8-sector SVG wagon wheel; demo simulator emits matching zones |
| Playing XI & Field Map UI | Present | `PlayingXIIntro.jsx`, `FieldMapCorner.jsx`, `FieldMapEditor.jsx`, and `PlayerDrawer.jsx` exist in repo *(verify desktop fixed positioning of corner widget & `fieldMaps` refresh preload)* |
| Light / Dark Scoreboard Theme | Implemented | Defaults to `dark`, pre-paint `localStorage` script (`krikbuzz_theme`), CSS custom properties |
| Multilingual UI (`en`, `hi`, `te`) | Implemented | `i18n.js` + `src/locales/{en,hi,te}.json` + Devanagari/Telugu font fallbacks *(add `admin.*` keys to locale JSONs if using localized `AdminPanel.jsx`)* |
| Opt-in 4 / 6 / Wicket pop-ups (`MatchCanvasFlash`) | Implemented | **Off by default** (`flashPopups: false` in `krikbuzz_notif_prefs`); toggle on in **Settings → Alerts** |
| Alerts, chimes & browser notifications (`NotificationBell`) | Implemented | Browser OS pop-ups off by default (`enabled: false`); sound chimes and in-app alert history on by default |
| Predictions & Leaderboard | Implemented | DB-backed matches via `/api/matches/:id/predictions` & `/leaderboard` (disabled on `demo`) |
| Moderated Live Chat | Implemented | Holds flagged messages (`held_for_review`), broadcasts `chat_removed` (disabled on `demo`) |
| Grounded Gemini Q&A & Over Summaries | Implemented | `services/ai.js` & `routes/ai.js`; `ask_match` / `over_break` modes tagged with `grounded_seq` (disabled on `demo`) |
| Admin Scoring Console | Implemented | Role-gated on `user.role === 'admin'`; cricket validation + wicket confirmation; `utils/deliveryGuard.js` on server *(verify scoped `formErrors`, `inn2*` resets, and `i18n` updates are applied)* |
| Automated tests (`backend/test/`) | Present | `scoring.test.js` and `contract.mjs` exist in repo; ensure `backend/package.json` wires `"test": "vitest run"` and run locally to confirm |
| Feed pagination / virtualization past 200 balls | Planned | `deliveries` API caps `limit` at `200` |
| PWA + background Web Push alerts | Planned | Current alerts require an open browser tab |

---

## Scripts

| Directory | Command | What it does |
| --- | --- | --- |
| `backend` | `npm run dev` | Runs `nodemon src/server.js` |
| `backend` | `npm start` | Runs `node src/server.js` |
| `backend` | `npm test` | Runs `vitest run` *(was previously a placeholder; verify `backend/package.json` is updated)* |
| `backend` | `npm run test:watch` | Runs `vitest` in watch mode *(if updated in `backend/package.json`)* |
| `frontend` | `npm run dev` | Starts Vite dev server *(verify script name in `frontend/package.json`)* |
| `frontend` | `npm run build` | Builds static bundle into `frontend/dist` *(verify script name in `frontend/package.json`)* |

*(Also verify any convenience scripts in root `package.json` and test runner usage for `backend/test/contract.mjs`.)*

---

## AI Usage Log

Record the AI assistance actually used while building this project (expand with any earlier sessions you ran).

| Date | Tool | Area | What AI Helped With | What Was Verified / Changed Manually |
| --- | --- | --- | --- | --- |
| `<YYYY-MM-DD>` | `<TOOL_NAME>` | Initial app build | `<Add earlier scaffolding, Gemini Q&A, or i18n tasks if applicable>` | `<Review & fill in>` |
| 2026-12-26 | Gemini | Frontend UI | Scoreboard theme and light/dark mode toggle across `index.html`, `index.css`, `App.jsx`, `ScorecardPanel.jsx`, and `PlayerDrawer.jsx` | Review styling in both themes and commit/push changes |
| 2026-12-26 | Gemini | Demo simulator | Designed `ballSimulator.js`, `routes/demo.js`, and integration updates to `ws.js`, `matches.js`, and `server.js` matching `schema.sql` and `HeatMapPanel.jsx` zones | Wire files into repo, test `/api/matches/demo` and `/ws` catch-up locally |
| 2026-12-26 | Gemini | Mobile-first UI & pop-up default | Wired `App.jsx` mobile-first shell, `Promise.allSettled`, WS backoff w/ jitter, `match_reset`, and opt-in `flashPopups: false` default for 4/6/wicket pop-ups | Run `npm run build`, verify toggle in **Settings → Alerts**, and test mobile layout |
| 2026-12-26 | Gemini | Bug fixes & cleanup | Updated `schema.sql` (`T10`, `fielder_id`), `backend/package.json` (`main`, Vitest scripts), `AdminPanel.jsx` (scoped `formErrors`, 2nd-innings resets, `i18n` fallbacks), and `App.jsx` initial-load flash fix (`loadingMatches`, `bootError`) | Apply updates to repo, run `ALTER TABLE` on existing DB, run `npm test` and `npm run build` |
| 2026-12-26 | Gemini | Documentation | Updated `README.md` and `ARCHITECTURE.md` to match the full folder tree (`db/`, `middleware/`, `services/`, `utils/`, `test/`, `locales/`, new components) | Fill in `.env.example` names, test logins, and confirm exact status of unreviewed modules |

---

## License

ISC (per `backend/package.json`) — update if you choose a different license.