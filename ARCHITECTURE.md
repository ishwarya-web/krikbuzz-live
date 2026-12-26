# Architecture — Krikbuzz Live

This document covers how **Krikbuzz Live** moves data from scorer/simulator to fans, how its PostgreSQL, in-memory demo, and mobile-first frontend layers are structured, and the main engineering trade-offs behind the current design.

---

## 1. System Architecture Diagram

```text
  [ Admin / Scorer UI ]                 [ Fans (Mobile-First SPA) ]
    (role === 'admin')              React • SVG • i18next • Motion
            │                               ▲            │
            │ POST score / lineup           │            │ REST (fetch)
            │ / moderation actions          │            │ + WS (/ws)
            ▼                               │            ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │                 Node.js + Express 5 Server (:4000)               │
  │                                                                  │
  │  Static SPA (frontend/dist)   REST Routers                       │
  │                               • /api/health                      │
  │                               • /api/auth, /teams, /players      │
  │                               • /api/matches/demo  (in-memory)   │
  │                               • /api/matches       (DB-backed)   │
  │                                 └─ matches, predictions,         │
  │                                    chat, ai (Q&A)                │
  │                               • /api/admin                       │
  │                                                                  │
  │  ┌─────────────────────────┐   ┌──────────────────────────────┐  │
  │  │ DemoBallSimulator       │   │ WebSocket Server (/ws)       │  │
  │  │ • id: 'demo', 2.5s tick │──▶│ • rooms Map<matchId, Set>    │  │
  │  │ • 5-over looping match  │   │ • 30s ping/pong heartbeat    │  │
  │  │ • monotonic seq         │   │ • subscribe / catchup (seq)  │  │
  │  └─────────────────────────┘   └───────────────▲──────────────┘  │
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
  └─────────────────────┘   └─────────────────────┘   └──────────────┘
```

### Communication Lanes

1. **REST API (`/api/*`)** handles initial loads and mutations:
   - App boot runs 4 parallel requests via `Promise.allSettled` (`/api/health`, `/api/matches`, `/api/teams`, `/api/players`) and optionally `/api/auth/me` if a token is stored, so a failure on one endpoint does not block startup.
   - Selecting a match clears prior match state and runs `loadBundle` via `Promise.allSettled` (8 parallel calls: match detail, deliveries, chat, Q&A, prediction summary, leaderboard, lineups, scorecard).
   - User actions submit via `POST` (predictions, chat messages, Q&A questions, admin scoring).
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
- On `match_reset`, the client resets `lastSeqRef.current` to `'0'`, clears deliveries, over summary, and any active flash, and refreshes the scorecard. *(Coordinate with `ballSimulator.js` so `seq` and catch-up replay match the reset behavior if the demo loop resets sequence numbers or keeps them monotonic.)*

### Frontend UI, Theme & Alert Defaults

- **Mobile-first navigation (`App.jsx`):** Uses `screen` (`'match' | 'matches'`), `bottomTab` (`'match' | 'predict' | 'chat' | 'ask' | 'teams' | 'admin'`), `matchSubTab` (`'feed' | 'scorecard' | 'heatmap'`), and a **Settings & Account** bottom sheet. Creating a match in `AdminPanel` refreshes the list and switches straight to it via `onMatchCreated`.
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

    players ||--o{ deliveries : bats_bowls_or_dismissed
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
        VARCHAR format "T20 | ODI | TEST"
        VARCHAR venue
        BIGINT team_a_id FK
        BIGINT team_b_id FK
        BIGINT toss_winner_id FK
        VARCHAR toss_decision "bat | bowl"
        BIGINT winner_team_id FK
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
        BIGSERIAL id PK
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

### Schema Notes & Drift

- **Composite uniqueness constraints:**
  - `innings (match_id, innings_number)` prevents duplicate innings records.
  - `deliveries (match_id, seq)` enforces unique monotonic sequence numbers per match.
  - `over_predictions (match_id, innings_number, over_number, user_id)` restricts each user to one prediction per over.
- **Indexes in `schema.sql`:** `idx_players_team`, `idx_deliveries_match_seq`, `idx_deliveries_innings_over`, `idx_predictions_lookup`, `idx_chat_match_created`, `idx_qa_match_type`.
- **Referenced outside `schema.sql`:** `backend/src/routes/matches.js` additionally queries `match_lineups` (`match_id`, `team_id`, `player_id`, `batting_order`, `is_captain`, `is_wicket_keeper`), `over_field_maps` (`match_id`, `innings_id`, `over_number`, ...), and `deliveries.fielder_id`. These should be consolidated into `schema.sql` or versioned migrations.
- **Field maps preload:** `App.jsx` currently keeps `fieldMaps` in state starting as `[]` and updates it via `handleFieldMapSaved`; wire an initial `GET` fetch in `loadBundle` if saved maps need to persist across refreshes.
- **Analytics zone vocabulary (`HeatMapPanel.jsx`):**
  - `pitch_zone`: `${length}_${line}` where `length` ∈ `{short, good, full, yorker}` and `line` ∈ `{wide_off, off, middle, leg, wide_leg}`
  - `shot_zone`: `{long_off, extra_cover, point, third_man, fine_leg, square_leg, mid_wicket, long_on}`

### Redis Key Layout

- **Pub/Sub channel:** `match:<matchId>:events` (subscribed via `pSubscribe('match:*:events')` on a dedicated duplicated client because subscribed connections cannot run normal commands)
- **Snapshot cache:** `match:<matchId>:snapshot` (JSON string, 24-hour TTL `EX: 86400`)

### In-Memory Demo Model (`id: 'demo'`)

Because every match foreign key in PostgreSQL is `BIGINT`, the string id `'demo'` is intercepted by `demoRouter` (mounted at `/api/matches/demo` before `matchesRouter`) and `ws.js`. The simulator keeps up to `200` deliveries in memory, reads real `teams` and `players` from PostgreSQL once at startup (with built-in fallback squads), writes **0 rows** to Neon during looping ticks, and blocks `POST` writes to predictions/chat/Q&A on `demo` so requests never fall through to `BIGINT` queries.

---

## 3. Key Trade-offs & Known Limitations

| Decision | Benefit | Trade-off / Known Gap | Future Path |
| --- | --- | --- | --- |
| **Native `ws` over Socket.IO / SSE** | Lightweight client/server footprint and full two-way control over rooms and `seq` catch-up | Client implements reconnect (exponential backoff + jitter), heartbeat, and `seq` catch-up manually | Add explicit REST gap-refetch if disconnect exceeds 100 missed deliveries |
| **In-memory `demo` simulator bypassing DB & Redis Pub/Sub** | Avoids ~34,560 Postgres rows/day and Upstash Pub/Sub churn at a `2.5s` tick; cleanly supports non-numeric `'demo'` ID | Demo state resets on server restart; single-node broadcast only; chat/predictions/Q&A/admin disabled on `demo` | If horizontally scaling to multiple backend nodes, run simulator on one leader and publish via Redis |
| **Derived scorecard computed on read (`matches.js`)** | Guarantees batting, bowling, maidens, FOW, and Manhattan chart always reflect the canonical `deliveries` log | Re-aggregates all match balls on every `/scorecard` request | Cache serialized scorecards in Redis keyed by `(match_id, last_seq)` for busy live matches |
| **PostgreSQL over NoSQL** | Strong relational integrity, `UNIQUE` constraints, and clean joins across matches, players, predictions, and moderation | Schema changes require migrations; drift exists between `schema.sql` and `matches.js` | Adopt versioned SQL migrations (`match_lineups`, `over_field_maps`, `fielder_id`) |
| **Plain CSS variables + raw SVG charts** | Custom mobile-first scoreboard look, pre-paint dark/light switching without flash, zero charting dependency | Stylesheet discipline needed as UI grows; limited interactive zoom/scrubbing | Modularize styles and adopt a charting library if adding multi-axis win-probability charts |
| **Single `App.jsx` state container (with `Promise.allSettled`)** | Centralized state, resilient partial loads, and ref-based socket stability (`playerNameByIdRef`, `notifPrefsRef`) | Balls still trigger broad re-renders across tabs | Extract `useMatchSocket` hook and per-tab components |
| **REST `limit=200` initial feed, `catchup` limit `100`** | Fast payloads for T20 matches | Longer formats (ODI / Test) miss early deliveries; long disconnects (>100 balls) truncate catch-up | Add cursor pagination (`beforeSeq`), list virtualization, and explicit gap-refetch |
| **Grounded AI Q&A (`grounded_seq`)** | Ties every answer to a known delivery snapshot to cut score hallucination | Answers lag behind deliveries bowled during the LLM call | Display snapshot age clearly and cache common `over_break` summaries |
| **Opt-in flash pop-ups & in-tab alerts vs Web Push** | Non-intrusive defaults (`flashPopups: false`, `enabled: false`); zero push infrastructure required | Browser alerts stop when the tab is closed; only follows the active `selectedId` | Turn into an installable PWA with Web Push and multi-match subscriptions |