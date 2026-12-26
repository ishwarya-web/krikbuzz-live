# Architecture — Krikbuzz Live

This document covers how **Krikbuzz Live** moves data from scorer/simulator to fans, how its PostgreSQL, in-memory demo, and mobile-first frontend layers are structured, and the main engineering trade-offs behind the current design.

> **Review note:** Descriptions of `db/migrate_xi.js`, `db/seed.js`, `demo/live.js`, `middleware/auth.js`, `routes/scorecard.js`, `services/ai.js`, `utils/deliveryGuard.js`, `utils/scoring.js`, `backend/test/*`, `FieldMapCorner.jsx`, `FieldMapEditor.jsx`, `PlayingXIIntro.jsx`, `locales/*.json`, `vite.config.js`, and root `package.json` reflect their module roles from the repository tree and references in reviewed files—verify exact internal details against those files as the repo evolves.

---

## 1. System Architecture Diagram

```text
  [ Admin / Scorer UI ]                 [ Fans (Mobile-First SPA) ]
    (role === 'admin')             React (Vite) • SVG • i18next • Motion
            │                               ▲            │
            │ POST score / lineup           │            │ REST (fetch)
            │ / field map / moderation      │            │ + WS (/ws)
            ▼                               │            ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │                 Node.js + Express 5 Server (:4000)               │
  │                                                                  │
  │  Static SPA (frontend/dist)   Middleware & Services              │
  │                               • middleware/auth.js (JWT / roles) │
  │                               • services/ai.js (Gemini client)   │
  │                               • utils/deliveryGuard.js           │
  │                               • utils/scoring.js                 │
  │                                                                  │
  │                               REST Routers                       │
  │                               • /api/health                      │
  │                               • /api/auth, /teams, /players      │
  │                               • /api/matches/demo  (in-memory)   │
  │                               • /api/matches       (DB-backed)   │
  │                                 └─ matches, scorecard,           │
  │                                    predictions, chat, ai (Q&A)   │
  │                               • /api/admin                       │
  │                                                                  │
  │  ┌─────────────────────────┐   ┌──────────────────────────────┐  │
  │  │ DemoBallSimulator       │   │ WebSocket Server (/ws)       │  │
  │  │ • id: 'demo', 2.5s tick │──▶│ • rooms Map<matchId, Set>    │  │
  │  │ • 5-over looping match  │   │ • 30s ping/pong heartbeat    │  │
  │  │ • demo/live.js helper   │   │ • subscribe / catchup (seq)  │  │
  │  │ • monotonic seq         │   └───────────────▲──────────────┘  │
  │  └─────────────────────────┘                   │                 │
  └───────────┬──────────────────────────┬─────────┴────────┬────────┘
              │                          │                  │
              ▼                          ▼                  ▼
  ┌─────────────────────┐   ┌─────────────────────┐   ┌──────────────┐
  │  PostgreSQL (Neon)  │   │   Redis (Upstash)   │   │ Google       │
  │  • Users, Teams     │   │  • Pub/Sub:         │   │ Gemini API   │
  │  • Players, Matches │   │    match:*:events   │   │ (@google/    │
  │  • Innings, Balls   │   │  • Snapshot cache:  │   │  genai)      │
  │  • Predictions,     │   │    match:<id>:      │   │ • Q&A        │
  │    Chat, Q&A        │   │    snapshot (24h)   │   │ • Summaries  │
  │  • migrate_xi.js /  │   └─────────────────────┘   └──────────────┘
  │    seed.js          │
  └─────────────────────┘
```

### Communication Lanes

1. **REST API (`/api/*`)** handles initial loads and mutations:
   - App boot runs parallel requests via `Promise.allSettled` (`/api/health`, `/api/matches`, `/api/teams`, `/api/players`) and optionally `/api/auth/me` if a token is stored, so a failure on one endpoint does not block startup. *(With the `loadingMatches` + `bootError` patch in `App.jsx`, `/api/matches` resolves independently and gates empty-state text so `"No match selected yet..."` does not flash on first paint.)*
   - Selecting a match clears prior match state and runs `loadBundle` via `Promise.allSettled` (parallel calls for match detail, deliveries, chat, Q&A, prediction summary, leaderboard, lineups, and scorecard).
   - Dedicated server modules separate concerns: `middleware/auth.js`, `routes/scorecard.js`, `services/ai.js`, `utils/deliveryGuard.js`, and `utils/scoring.js`.
   - User actions submit via `POST` / `PATCH` / `PUT` (predictions, chat messages, Q&A questions, admin scoring, lineups, field maps).
2. **WebSocket (`/ws`)** handles low-latency server-to-client fanout:
   - Clients subscribe with `{ type: "subscribe", matchId, sinceSeq }`.
   - On close, the client reconnects using **exponential backoff with random jitter**: `min(15000, 1500 * 1.6^attempt)` multiplied by `0.8–1.2`.
   - Server validates `matchId` (`'demo'` or digits `/^\d+$/`), joins the in-memory room, sends `subscribed`, and replays missed balls via `catchup` (up to 100 deliveries ordered by `seq ASC`).
   - DB-backed match events go through `publishMatchEvent` -> Redis Pub/Sub (`match:<id>:events`) -> dedicated duplicate subscriber client -> `broadcastToRoom` across connected nodes.
   - `DemoBallSimulator` calls `broadcastToRoom` directly to avoid Upstash Pub/Sub command churn every 2.5 seconds on a single server.
   - A 30-second ping/pong heartbeat terminates dead sockets and cleans up `rooms`.

### Lossless Delivery Flow (Client Sync)

Every delivery carries a monotonically increasing sequence number (`seq`):
- The client stores the highest seen value in `lastSeqRef` (a `useRef`, avoiding socket teardowns on every ball).
- On reconnect, the client sends `sinceSeq: lastSeqRef.current`.
- Incoming balls from initial REST fetch, `catchup`, and live `delivery` events all pass through `mergeDeliveries`, which uses a `Map` keyed by `String(d.seq)` for idempotent deduplication and sorts newest-first for the feed.
- Alerts and optional `MatchCanvasFlash` pop-ups fire only when `isNewDelivery` (`seqNum > lastSeqRef.current`) is true, preventing duplicates on reconnect races.
- On `match_reset`, the client resets `lastSeqRef.current` to `'0'`, clears deliveries, over summary, and any active flash, and refreshes the scorecard. *(Note: `DemoBallSimulator._initMatch()` keeps `this.seq` monotonically increasing across match loops while clearing `this.deliveries`; keep `ws.js` catch-up aligned with that behavior so reconnecting clients don't miss balls after a reset.)*

### Frontend UI, Theme, Localization & Alert Defaults

- **Build & entry (`frontend/`):** Configured with Vite (`vite.config.js`), booted via `src/main.jsx`, with Google Fonts (incl. Devanagari and Telugu) and a pre-paint theme script in `index.html`.
- **Mobile-first navigation (`App.jsx`):** Uses `screen` (`'match' | 'matches'`), `bottomTab` (`'match' | 'predict' | 'chat' | 'ask' | 'teams' | 'admin'`), `matchSubTab` (`'feed' | 'scorecard' | 'heatmap'`), and a **Settings & Account** bottom sheet. Creating a match in `AdminPanel` refreshes the list and switches straight to it via `onMatchCreated`.
- **Supporting components:**
  - `ScorecardPanel.jsx`, `HeatMapPanel.jsx`, `PlayerDrawer.jsx`, `PlayingXIIntro.jsx`
  - `FieldMapCorner.jsx` (floating corner widget) and `FieldMapEditor.jsx` (admin drag-and-drop editor imported by `AdminPanel.jsx`)
  - `AdminPanel.jsx` (scoring validation, wicket confirmation dialog, lineup/create/moderation tabs; updated version scopes `formErrors` per form, resets/auto-populates 2nd-innings openers on match change, and adds `react-i18next` hooks with English `defaultValue` fallbacks)
  - `AuthModal.jsx`, `MatchCanvasFlash.jsx`, `NotificationBell.jsx`
- **Localization (`src/i18n.js` & `src/locales/`):** Configures `en`, `hi`, and `te` resources (`en.json`, `hi.json`, `te.json`), `localStorage` + `navigator` detection, `fallbackLng: 'en'`, and syncs `document.documentElement.lang`.
- **Socket stability refs:** `playerNameByIdRef`, `notifPrefsRef`, `showFlashRef`, and `pushAlertRef` keep WebSocket message handling fresh without forcing reconnects when state or preferences change.
- **Theme (`krikbuzz_theme`):** Defaults to `'dark'` in `readStoredTheme()` and persists via `localStorage`.
- **Alert & pop-up preferences (`krikbuzz_notif_prefs`):**
  - `enabled: false` (in `NotificationBell.jsx` `DEFAULT_NOTIF_PREFS`) — Browser OS `Notification` pop-ups are off by default.
  - `flashPopups: false` (normalized in `App.jsx` state initialization and listed in `SHEET_ALERT_TOGGLES`) — Full-screen 4 / 6 / wicket celebration pop-ups (`MatchCanvasFlash`) are **off by default**. Read via `notifPrefsRef` inside `ws.onmessage`; turning it off immediately triggers `clearFlash()`.
  - `sound`, `wickets`, `boundaries`, `overSummary`, `predictions`, and `matchStatus` default to `true` in `NotificationBell.jsx` for in-app alert history and Web Audio chimes.

### WebSocket Event Catalog

| Direction | Event `type` | Purpose |
| --- | --- | --- |
| Client -> Server | `ping` | Keepalive check (server replies `pong`) |
| Client -> Server | `subscribe` | Join match room with optional `sinceSeq` catch-up |
| Client -> Server | `unsubscribe` | Leave match room |
| Server -> Client | `connected` / `subscribed` / `unsubscribed` / `pong` / `error` | Connection & room control |
| Server -> Client | `catchup` | Missed deliveries after `sinceSeq` (`seq ASC`, up to 100) |
| Server -> Client | `delivery` | New ball + updated match `snapshot` |
| Server -> Client | `over_complete` | End-of-over notification |
| Server -> Client | `predictions_settled` | Actual runs/wicket + triggers leaderboard refresh |
| Server -> Client | `match_status` | Live/break/completed status transitions |
| Server -> Client | `match_reset` | Signals start of a new looping `demo` match (clears client state & resets `lastSeqRef`) |
| Server -> Client | `lineup_updated` | Triggers lineup & scorecard refresh |
| Server -> Client | `chat_message` / `chat_removed` | Live chat append / moderation removal |
| Server -> Client | `qa_answered` | Grounded AI answer tagged with `grounded_seq` |
| Server -> Client | `over_summary` | AI-generated over summary banner |

---

## 2. Data Model

### Entity-Relationship Diagram (`backend/src/db/schema.sql`)

```mermaid
erDiagram
    users ||--o{ over_predictions : submits
    users ||--o{ chat_messages : posts
    users ||--o{ qa_interactions : asks

    teams ||--o{ players : has
    teams ||--o{ matches : plays_as_team_a_or_b
    teams ||--o{ innings : bats_or_bowls

    matches ||--o{ innings : contains
    matches ||--o{ deliveries : logs
    matches ||--o{ over_predictions : hosts
    matches ||--o{ chat_messages : hosts
    matches ||--o{ qa_interactions : hosts

    innings ||--o{ deliveries : records

    players ||--o{ deliveries : bats_bowls_dismissed_or_fields
    players ||--o{ innings : at_crease_or_bowling

    users {
        BIGSERIAL id PK
        VARCHAR name
        VARCHAR email UK
        TEXT password_hash
        VARCHAR role "fan | admin"
        BOOLEAN is_muted
        TIMESTAMPTZ created_at
    }

    teams {
        BIGSERIAL id PK
        VARCHAR name
        VARCHAR short_name UK
        VARCHAR country
        VARCHAR coach
        VARCHAR home_venue
        TEXT logo_url
    }

    players {
        BIGSERIAL id PK
        BIGINT team_id FK
        VARCHAR name
        INT jersey_number
        VARCHAR role "batsman | bowler | all_rounder | wicket_keeper"
        INT matches_played
        INT runs_scored
        INT wickets_taken
        NUMERIC batting_average
        NUMERIC strike_rate
        NUMERIC economy_rate
    }

    matches {
        BIGSERIAL id PK
        VARCHAR title
        VARCHAR format "T20 | T10* | ODI | TEST"
        VARCHAR venue
        BIGINT team_a_id FK
        BIGINT team_b_id FK
        BIGINT toss_winner_id FK
        VARCHAR toss_decision "bat | bowl"
        VARCHAR winner_team_id FK
        VARCHAR status "upcoming | live | break | completed"
        INT total_overs
        INT current_innings
        BIGINT last_seq
        TIMESTAMPTZ scheduled_at
        VARCHAR status_text
    }

    innings {
        BIGSERIAL id PK
        BIGINT match_id FK
        INT innings_number "1..4 (UK w/ match_id)"
        BIGINT batting_team_id FK
        BIGINT bowling_team_id FK
        INT runs
        INT wickets
        INT legal_balls
        INT extras
        INT target_runs
        BIGINT striker_id FK
        BIGINT non_striker_id FK
        BIGINT current_bowler_id FK
        BOOLEAN is_completed
    }

    deliveries {
        BIGINT id PK
        BIGINT match_id FK
        BIGINT innings_id FK
        BIGINT seq "UK w/ match_id"
        INT over_number
        INT ball_in_over
        BIGINT batsman_id FK
        BIGINT bowler_id FK
        INT runs_bat
        INT extras
        VARCHAR extra_type "wide | no_ball | bye | leg_bye | penalty"
        BOOLEAN is_legal_ball
        BOOLEAN is_wicket
        VARCHAR wicket_type
        BIGINT dismissed_player_id FK
        BIGINT fielder_id FK "added in updated schema*"
        TEXT pitch_zone
        TEXT shot_zone
        TEXT commentary
    }

    over_predictions {
        BIGSERIAL id PK
        BIGINT match_id FK
        INT innings_number
        INT over_number
        BIGINT user_id FK
        INT predicted_runs
        BOOLEAN predicted_wicket
        INT actual_runs
        BOOLEAN actual_wicket
        INT points_awarded
        BOOLEAN is_settled
    }

    chat_messages {
        BIGSERIAL id PK
        BIGINT match_id FK
        BIGINT user_id FK
        TEXT body
        VARCHAR moderation_status "approved | flagged | removed"
        VARCHAR moderation_reason
    }

    qa_interactions {
        BIGSERIAL id PK
        BIGINT match_id FK
        BIGINT user_id FK
        VARCHAR qa_type "ask_match | over_break"
        INT over_number
        TEXT question
        TEXT answer
        BIGINT grounded_seq
        VARCHAR status "pending | answered | rejected"
    }
```

*\*In the diagram above, `T10` in `matches.format` and `deliveries.fielder_id` reflect the updated `schema.sql` patch (existing Postgres databases require `ALTER TABLE` statements since `CREATE TABLE IF NOT EXISTS` does not modify existing tables). Also note `matches.winner_team_id` is `BIGINT REFERENCES teams(id)` in `schema.sql`.*

### Schema Notes & Drift

- **Composite uniqueness constraints:**
  - `innings (match_id, innings_number)` prevents duplicate innings records.
  - `deliveries (match_id, seq)` enforces unique monotonic sequence numbers per match.
  - `over_predictions (match_id, innings_number, over_number, user_id)` restricts each user to one prediction per over.
- **Indexes in `schema.sql`:** `idx_players_team`, `idx_deliveries_match_seq`, `idx_deliveries_innings_over`, `idx_predictions_lookup`, `idx_chat_match_created`, `idx_qa_match_type`.
- **Tables outside base `schema.sql`:** `routes/matches.js` additionally queries `match_lineups` and `over_field_maps`. Confirm whether `backend/src/db/migrate_xi.js` creates them and consolidate DDL into versioned migrations.
- **Field maps preload:** `App.jsx` starts `fieldMaps` at `[]` and updates it on save via `handleFieldMapSaved`; wire an initial `GET` fetch in `loadBundle` if saved maps need to persist across refreshes.
- **Analytics zone vocabulary (`HeatMapPanel.jsx`):**
  - `pitch_zone`: `${length}_${line}` where `length` ∈ `{short, good, full, yorker}` and `line` ∈ `{wide_off, off, middle, leg, wide_leg}`
  - `shot_zone`: `{long_off, extra_cover, point, third_man, fine_leg, square_leg, mid_wicket, long_on}`

### Redis Key Layout

- **Pub/Sub channel:** `match:<matchId>:events` (subscribed via `pSubscribe('match:*:events')` on a dedicated duplicated client because subscribed connections cannot run normal commands)
- **Snapshot cache:** `match:<matchId>:snapshot` (JSON string, 24-hour TTL `EX: 86400`)

### In-Memory Demo Model (`id: 'demo'`)

Because every match foreign key in PostgreSQL is `BIGINT`, the string id `'demo'` is intercepted by `demoRouter` (mounted at `/api/matches/demo` before `matchesRouter`) and `ws.js`. The simulator keeps up to `200` deliveries in memory, reads real `teams` and `players` from PostgreSQL once at startup (with built-in fallback squads), writes **0 rows** to Neon during looping ticks, and blocks `POST` writes to predictions/chat/Q&A on `demo` so requests never fall through to `BIGINT` queries. *(Note: `backend/src/demo/live.js` also exists alongside `ballSimulator.js`.)*

---

## 3. Contract & Verification Notes

Verify these alignment points against `backend/test/contract.mjs`, `backend/test/scoring.test.js`, `routes/`, and `realtime/ws.js`:

- **WebSocket payload format:** `ballSimulator.js` emits `{ type: 'delivery', delivery, snapshot }` with `delivery.seq` as a string (`String(this.seq)`). Confirm `ws.js` translates or emits `{ type: 'ball', seq: <integer> }` if automated tests expect that shape at `/ws?matchId=<id>&since=<seq>`.
- **`getDeliveries` catch-up slicing & `overFilter`:** `ballSimulator.js` currently uses `filtered.slice(-limit)` (which drops the earliest missed deliveries if more than `200` are queued) and checks `overFilter !== undefined && overFilter !== ''` (so `null` coerces to over `0`).
- **Predictions contract:** `schema.sql` models `predicted_runs INT` and `predicted_wicket BOOLEAN` on `over_predictions`—confirm `routes/predictions.js` maps any `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) contract and handles `'demo'` if required.
- **Chat moderation status code:** Confirm `POST /api/matches/:id/chat` returns HTTP `422` when blocking abusive text if required by contract tests.
- **Desktop field-map positioning:** In `index.css`, `.field-corner-card` and `.field-corner-pill` use `position: fixed` while `.kb-bottom-nav` switches to `position: absolute` inside the centered phone frame at `>= 541px`, so the corner widget anchors to the browser viewport edge on desktop.

---

## 4. Key Trade-offs & Known Limitations

| Decision | Benefit | Trade-off / Known Gap | Future Path |
| --- | --- | --- | --- |
| **Native `ws` over Socket.IO / SSE** | Lightweight client/server footprint and full two-way control over rooms and `seq` catch-up | Client implements reconnect (exponential backoff + jitter), heartbeat, and `seq` catch-up manually | Add explicit REST gap-refetch if disconnect exceeds 100 missed deliveries |
| **In-memory `demo` simulator bypassing DB & Redis Pub/Sub** | Avoids ~34,560 Postgres rows/day and Upstash Pub/Sub churn at a `2.5s` tick; cleanly supports non-numeric `'demo'` ID | Demo state resets on server restart; single-node broadcast only; chat/predictions/Q&A/admin disabled on `demo` | If horizontally scaling to multiple backend nodes, run simulator on one leader and publish via Redis |
| **Derived scorecard computed on read (`routes/matches.js`, `routes/scorecard.js`, `utils/scoring.js`)** | Guarantees batting, bowling, maidens, FOW, and Manhattan chart always reflect the canonical `deliveries` log | Re-aggregates all match balls on every `/scorecard` request | Cache serialized scorecards in Redis keyed by `(match_id, last_seq)` for busy live matches |
| **PostgreSQL over NoSQL** | Strong relational integrity, `UNIQUE` constraints, and clean joins across matches, players, predictions, and moderation | Schema changes require migrations; keep `schema.sql` and `migrate_xi.js` in sync | Adopt versioned SQL migrations (`match_lineups`, `over_field_maps`, `fielder_id`, `T10`) |
| **Plain CSS variables + raw SVG charts** | Custom mobile-first scoreboard look, pre-paint dark/light switching without flash, zero charting dependency | Stylesheet discipline needed as UI grows; desktop `position: fixed` corner widget offset | Modularize styles and anchor floating field map relative to `.kb-phone` on desktop |
| **Single `App.jsx` state container (`Promise.allSettled`)** | Centralized state, resilient partial loads, and ref-based socket stability (`playerNameByIdRef`, `notifPrefsRef`) | Balls still trigger broad re-renders across tabs; needs `loadingMatches` guard to avoid initial empty-state flash | Extract `useMatchSocket` hook and per-tab components |
| **REST `limit=200` initial feed, `catchup` limit `100`** | Fast payloads for T20 matches | Longer formats (ODI / Test) miss early deliveries; long disconnects (>100 balls) truncate catch-up | Add cursor pagination (`beforeSeq`), list virtualization, and explicit gap-refetch |
| **Grounded AI Q&A (`grounded_seq`, `services/ai.js`)** | Ties every answer to a known delivery snapshot to cut score hallucination | Answers lag behind deliveries bowled during the LLM call | Display snapshot age clearly and cache common `over_break` summaries |
| **Tests present (`backend/test/scoring.test.js`, `contract.mjs`)** | Dedicated unit & contract test files in repo | Confirm `backend/package.json` wires `"test": "vitest run"` and run in CI | Add frontend component smoke tests and GitHub Actions check |
| **Opt-in flash pop-ups & in-tab alerts vs Web Push** | Non-intrusive defaults (`flashPopups: false`, `enabled: false`); zero push infrastructure required | Browser alerts stop when the tab is closed; only follows the active `selectedId` | Turn into an installable PWA with Web Push and multi-match subscriptions |