# Krikbuzz Live — System Architecture

## 1. Overview

Krikbuzz Live is a web-based real-time cricket match centre. The browser renders the match experience, while a Node.js service owns match state, authentication, cricket calculations, persistence, AI-assisted features and realtime delivery.

The deployment is split across two public services:

- **Frontend:** React + TypeScript + Vite on Vercel.
- **Backend:** Node.js + Express + TypeScript on Render.
- **Data:** PostgreSQL (Neon) and Redis (Upstash).
- **AI provider:** Groq.

The architecture prioritizes persisted delivery history and replayable sequence numbers. Realtime messages are notifications of committed database state; the database remains the source of truth.

## 2. High-level system diagram

```mermaid
flowchart TB
    Fan[Fan / Admin browser]
    Vercel[Vercel - React + Vite]
    API[Render - Node.js / Express]
    WS[Native WebSocket + Socket.IO]
    PG[(Neon PostgreSQL)]
    Redis[(Upstash Redis)]
    Groq[Groq API]

    Fan -->|HTTPS| Vercel
    Vercel -->|REST / HTTPS| API
    Vercel <-->|WebSocket /wss| WS
    WS --- API
    API -->|Prisma ORM| PG
    API <-->|Pub/Sub, rate limits, adapter| Redis
    API -->|AI moderation, commentary, Q&A| Groq
```

## 3. Runtime components

### Frontend

The `web/` directory contains the Vite application.

Responsibilities:
- Render match centre, scorecard, innings and player statistics.
- Authenticate users and send bearer tokens to protected API routes.
- Submit predictions and chat messages.
- Display leaderboard and AI match insights.
- Maintain the last processed delivery sequence for reconnect replay.
- Use `VITE_API_URL` as the backend origin.

The frontend is a static build deployed to Vercel. It does not hold private server credentials. Any `VITE_*` variable is exposed to the browser and must be treated as public.

### HTTP API

The Express application created by `createApp()` serves REST endpoints and shared middleware.

Responsibilities:
- Validate requests and enforce authentication / role checks.
- Return match data, scorecards, statistics and chat history.
- Accept predictions, chat messages and match questions.
- Expose liveness and readiness checks.
- Apply request rate limits and CORS policy.

### Realtime gateway

The backend creates:
- A native WebSocket server using `ws`.
- A Socket.IO server using the `/ws` path.
- A Redis adapter for Socket.IO when Redis is configured.

Clients identify a match with `matchId` and provide a sequence cursor using `since`. The server validates the match and cursor before registering a connection.

### Demo simulator

The server starts the demo match during startup through `startDemo()`. A server-side loop finds active simulated matches, generates a delivery, and sends it through the same ball-write path used by the application. The simulator does not require a browser to remain connected.

The demo is persisted in PostgreSQL. The database transaction controls sequence allocation, score changes, innings transitions and prediction settlement.

### AI integration

Groq is used for selected language tasks:
- Chat moderation.
- Delivery commentary and match insights.
- Natural-language match questions.

AI output is not the authority for the score. Cricket facts and statistics are calculated from persisted match data. Where model output is unavailable or invalid, supported features use deterministic fallback behavior; chat moderation fails closed.

## 4. Data architecture

PostgreSQL is the system of record. Prisma schema and migrations live under `prisma/`.

| Entity | Responsibility |
|---|---|
| `User` | Account identity, password hash and FAN / ADMIN role |
| `Match` | Teams, status, current sequence and simulation state |
| `Innings` | Cycle, innings number, batting state and current totals |
| `BallEvent` | Immutable delivery history, sequence, runs, extras and wicket details |
| `Prediction` | One user's prediction for an innings and over, result and points |
| `ChatMessage` | Persisted fan chat associated with a match and user |

Important constraints include:
- Unique `(matchId, seq)` for delivery ordering.
- Unique `(matchId, clientEventId)` for idempotent delivery writes.
- Unique `(userId, inningsId, overNumber)` for one prediction per over.
- Foreign keys from innings and events to their match, and from predictions / chat to their owners.

## 5. Delivery write and replay flow

```mermaid
sequenceDiagram
    participant Sim as Demo simulator
    participant API as Backend
    participant DB as PostgreSQL
    participant R as Redis
    participant Client as Connected client

    Sim->>API: Generate delivery
    API->>DB: Transaction: lock match and validate state
    API->>DB: Allocate seq, persist ball and update score
    API->>DB: Settle prediction / transition if required
    DB-->>API: Commit
    API->>R: Publish wake-up / cross-instance event
    API-->>Client: Deliver ordered ball event
    Client->>Client: Process event and advance seq cursor
    Note over Client,API: Reconnect sends last processed seq
    Client->>API: Connect with matchId and since
    API->>DB: Query persisted events where seq > since
    DB-->>API: Ordered event batch
    API-->>Client: Replay missing events
```

Key invariants:
1. Sequence numbers are allocated in the database transaction.
2. A ball is broadcast only after the transaction commits.
3. The unique match sequence prevents duplicate sequence allocation.
4. A reconnecting client supplies its last successfully processed sequence.
5. Replay reads persisted events in ascending sequence order.
6. Redis wake-ups accelerate delivery; periodic reconciliation queries recover missed notifications.
7. A client must not advance its cursor past an event it has not processed.

Redis is not the durable event store. If Redis is unavailable, cross-instance coordination and shared rate limiting are degraded; PostgreSQL still holds the event history.

## 6. Cricket rules and prediction scoring

The cricket engine calculates totals from deliveries and extras. Legal balls determine over progression; wides and no-balls add runs but do not count as legal deliveries.

Predictions are submitted for an innings and over using one of three buckets:
- 0–5 runs
- 6–10 runs
- 11+ runs

The database uniqueness constraint prevents duplicate picks by the same user for the same innings and over. The result is settled when the over completes, including the final partial over when an innings ends. Current scoring awards 10 points for an exact bucket and 3 points for a neighboring bucket.

## 7. Authentication and security boundaries

- Passwords are stored as hashes, not plaintext.
- JWTs authenticate API requests.
- The backend checks the current database role for protected admin operations.
- Signup creates a fan account; it does not expose an admin-registration path.
- Chat and other sensitive operations are rate-limited.
- Chat moderation rejects unsafe messages rather than accepting them when moderation fails.
- CORS is restricted to the configured `WEB_ORIGIN`.
- Production requires TLS Redis, a Groq key, an HTTPS frontend origin and PostgreSQL SSL mode `require` or `verify-full`.

Secrets belong only in Render's private environment configuration. The frontend may contain only public configuration such as `VITE_API_URL`.

## 8. Deployment topology

### Vercel frontend

| Setting | Value |
|---|---|
| Repository | `om0819/krikbuzz-live-api` |
| Branch | `submission/integrated-live` |
| Root directory | `web` |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node | 24.x |
| Public environment | `VITE_API_URL` |

### Render backend

| Setting | Value |
|---|---|
| Repository | `om0819/krikbuzz-live-api` |
| Branch | `submission/integrated-live` |
| Root directory | Repository root |
| Build command | `npm run setup && npm run build` |
| Start command | `npm start` |
| Health check | `/api/ready` |

Required backend configuration:
- `NODE_ENV=production`
- `DATABASE_URL` — Neon application connection with `sslmode=require`
- `DIRECT_URL` — direct Neon connection for Prisma CLI / migrations
- `REDIS_URL` — Upstash TLS URL (`rediss://`)
- `JWT_SECRET`
- `GROQ_API_KEY` and optionally `GROQ_MODEL`
- `WEB_ORIGIN` — exact Vercel HTTPS origin
- `AUTO_SIMULATE_DEMO=true` when automatic demo simulation is enabled

Render Free instances spin down when idle. This introduces cold-start delay and interrupts an always-live match experience; it is a deployment/demo tier, not the recommended always-on production tier.

### Startup and readiness

The backend starts by connecting to PostgreSQL, initializes the demo match, starts the HTTP server and begins the simulation loop. Render should route traffic only after `/api/ready` reports dependencies are ready.

Database migrations should be applied deliberately before the application relies on the new schema. Confirm the target database and take a backup before production migrations.

## 9. Failure handling and operational limits

| Failure | Expected behavior / consideration |
|---|---|
| Groq unavailable | AI commentary / questions may use deterministic fallback; moderation fails closed |
| Redis unavailable | Realtime cross-instance coordination and shared rate limits are degraded |
| PostgreSQL unavailable | Persisted match writes and readiness fail; do not treat volatile state as authoritative |
| Client disconnect | Reconnect with last processed sequence and replay missing balls |
| Missed Redis notification | Periodic database reconciliation checks for missed deliveries |
| Render free instance sleeps | First request may wait for instance wake-up; simulation pauses while process is stopped |
| Slow client | Socket output is bounded; a client exceeding the buffered threshold is terminated and must reconnect/replay |

The current design is suitable for a demonstrable live match centre, but the included tests do not prove high-scale capacity. At large audience sizes, add cached versioned score snapshots, leaderboard deltas, bounded AI queues, backpressure, horizontal socket workers, partitioning by match, and detailed tail-latency monitoring.

## 10. Verification checklist

- [ ] `GET /api/health` responds.
- [ ] `GET /api/ready` confirms database and configured dependencies.
- [ ] Frontend loads over HTTPS.
- [ ] Signup and login work.
- [ ] Match score and innings statistics load.
- [ ] Native WebSocket and Socket.IO connections upgrade successfully.
- [ ] Ball sequence numbers increase without gaps.
- [ ] Reconnect replays missing deliveries.
- [ ] Prediction submission and settlement work.
- [ ] Chat moderation and rate limiting work.
- [ ] AI question answers are grounded in match facts.
- [ ] Render logs show no repeated database / Redis errors.

---

**Architecture principle:** PostgreSQL is authoritative for match state and delivery history; Redis coordinates realtime delivery; WebSocket connections provide low-latency updates; the frontend reconstructs continuity through sequence-based replay.
