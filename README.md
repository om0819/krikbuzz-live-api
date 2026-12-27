# Krikbuzz Live

A real-time cricket match centre built around a continuously running T20 demo match. Follow the score, replay every delivery, read ball-by-ball commentary, make over predictions, compete on the leaderboard, chat with other fans, and ask questions about match facts.

**Live application:** https://krikbuzz-live-web-one.vercel.app  
**Backend API:** https://krikbuzz-live-api-mcni.onrender.com  
**Repository:** https://github.com/om0819/krikbuzz-live-api

## What it includes

- Live T20 scorecard and innings statistics.
- Ordered ball-by-ball delivery stream with reconnect replay.
- Real-time updates over native WebSockets and Socket.IO.
- User signup, login and role-protected admin actions.
- Over-run predictions, settlement and leaderboard points.
- Fan chat with rate limiting and AI moderation.
- Match questions grounded in calculated match facts.
- AI-assisted commentary and match insights, with deterministic fallbacks.
- Always-live demo match that starts automatically when the server starts.
- Mobile-oriented interface with a timestamped public scorecard cache for offline reload.

## Technology

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, TypeScript, Express |
| Real-time | Native WebSocket, Socket.IO |
| Database | PostgreSQL, Prisma ORM |
| Cache / coordination | Redis, ioredis, Socket.IO Redis adapter |
| Authentication | JWT with jose, bcryptjs |
| AI | Groq API |
| Frontend hosting | Vercel |
| Backend hosting | Render |
| Database hosting | Neon PostgreSQL |
| Redis hosting | Upstash Redis |

## Repository layout

```text
.
├── checks/                 # Build, demo, cluster and live verification scripts
├── prisma/
│   ├── migrations/         # Versioned PostgreSQL migrations
│   └── schema.prisma       # Database schema
├── src/
│   ├── config/             # Environment configuration
│   ├── lib/                # Database, cricket, realtime and server utilities
│   ├── routes/             # HTTP API routes
│   ├── server.ts           # HTTP, WebSocket and simulation entry point
│   └── ...
├── web/                    # React + Vite frontend
├── railway.json            # Legacy Railway configuration
├── render.yaml             # Render configuration, if maintained
├── package.json            # Backend scripts and dependencies
└── README.md
```

## Local development

### Requirements

- Node.js 24
- npm
- PostgreSQL
- Redis for production-like realtime and multi-instance testing
- A Groq API key for live AI moderation/commentary features

Use a dedicated development database and never commit a `.env` file or credentials.

### Environment

Copy `.env.example` to `.env` if the example file exists, then configure the values for your local services.

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Runtime mode; use `development` locally and `production` on the hosted backend |
| `PORT` | HTTP server port; Render supplies this automatically |
| `DATABASE_URL` | PostgreSQL connection used by the application |
| `DIRECT_URL` | Direct PostgreSQL connection used by Prisma CLI outside tests |
| `TEST_DIRECT_URL` | Disposable test database connection |
| `REDIS_URL` | Redis connection; use a TLS `rediss://` URL in production |
| `JWT_SECRET` | Private signing secret; generate a unique random value of at least 32 characters |
| `GROQ_API_KEY` | Private Groq API key |
| `GROQ_MODEL` | Groq model identifier |
| `WEB_ORIGIN` | Exact browser origin allowed by backend CORS; no trailing slash |

Do not put database credentials, JWT secrets or AI API keys in frontend `VITE_*` variables. The only public frontend API setting is `VITE_API_URL`.

### Install, build and run

Run these commands from the repository root:

```bash
npm run setup
npm run build
npm run db:deploy
npm start
```

The root setup script installs backend dependencies and the dependencies in `web/`. The root build generates Prisma Client, compiles the backend, copies required Prisma engine assets and builds the Vite frontend.

Open http://localhost:4000 (or the configured local port). The server initializes the demo match on startup. Do not run multiple independent demo simulators against the same environment.

For frontend-only development:

```bash
cd web
npm run dev
```

Set `VITE_API_URL` in the frontend environment to the backend API origin. Configure the backend `WEB_ORIGIN` to the frontend's local origin.

## Deployment

The current deployment separates the frontend and backend.

### Backend — Render

- Repository: `om0819/krikbuzz-live-api`
- Branch: `submission/integrated-live`
- Root directory: repository root
- Runtime: Node
- Build command: `npm run setup && npm run build`
- Start command: `npm start`
- Pre-deploy migration command: `npm run db:deploy` (where supported by the selected Render service plan)
- Health check path: `/api/ready`

Configure these values in Render's private Environment settings:

- `NODE_ENV=production`
- `DATABASE_URL` — Neon PostgreSQL URL with `sslmode=require`
- `DIRECT_URL` — direct Neon connection URL for the same database
- `REDIS_URL` — Upstash TLS TCP URL beginning with `rediss://`
- `JWT_SECRET` — private random secret
- `GROQ_API_KEY` and optionally `GROQ_MODEL`
- `WEB_ORIGIN` — the deployed Vercel HTTPS origin, with no trailing slash
- `AUTO_SIMULATE_DEMO=true` if automatic demo simulation is desired

Never print or commit production secret values. Confirm that both PostgreSQL URLs point to the intended database before applying migrations. Back up important data before schema changes.

**Free instance limitation:** Render Free services spin down after inactivity and may take around 50 seconds or more to wake up. This can interrupt the always-live experience and delay WebSocket reconnection. Use an always-on paid instance for a production live-match experience.

### Frontend — Vercel

- Repository: `om0819/krikbuzz-live-api`
- Branch: `submission/integrated-live`
- Root directory: `web`
- Framework: Vite
- Install command: `npm ci`
- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `VITE_API_URL=https://krikbuzz-live-api-mcni.onrender.com`

After the final Vercel domain is assigned, set Render's `WEB_ORIGIN` to that exact HTTPS origin and redeploy the backend. If the Vercel domain changes, update `WEB_ORIGIN` accordingly.

## API overview

The API is served from the backend origin. The readiness endpoint is `GET /api/ready`.

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Liveness |
| `GET /api/ready` | Database / dependency readiness |
| `POST /api/auth/signup` | Register a fan account |
| `POST /api/auth/login` | Authenticate and receive a token |
| `GET /api/auth/me` | Return the authenticated user |
| `GET /api/matches` | List matches and current match summaries |
| `GET /api/matches/:id/balls?since=0` | Fetch ordered deliveries after a sequence number |
| `GET /api/matches/:id/stats` | Innings and player statistics |
| `POST /api/matches/:id/predictions` | Submit an over prediction |
| `GET /api/matches/:id/leaderboard` | Match leaderboard |
| `GET /api/matches/:id/chat` | Read chat history |
| `POST /api/matches/:id/chat` | Submit a moderated chat message |
| `POST /api/matches/:id/ask` | Ask a question about match facts |
| `POST /api/matches/:id/simulate` | Admin-only simulation control |

For the precise request and response contracts, inspect the route implementations in `src/routes/`.

### Real-time connections

Two WebSocket interfaces are exposed on the `/ws` path:

- Native WebSocket: connect with `?matchId=demo&since=0`.
- Socket.IO: use path `/ws` and provide `matchId` and `since` in the connection query.

Ball events carry a monotonically increasing per-match `seq). On reconnect, send the last successfully processed sequence as `since`; the server replays later persisted events in order. Advance the cursor only after processing the event. Chat and AI insight events are separate event types.

## Testing

Use a disposable test database and isolated Redis instance. Never run tests against production data.

```bash
npm run db:deploy
npm run test:all
```

The aggregate suite builds the application and runs unit, cluster, demo and frontend tests. Some checks require local PostgreSQL, Redis, Chromium and the configured test environment. See the test scripts in `package.json` and the checks under `checks/` for details.

For a deployed realtime verification run, use the live check script against your own HTTPS backend:

```bash
node checks/live.mjs https://YOUR-BACKEND-DOMAIN
```

Only run this against an environment you own and are authorized to test.

## Security and operational notes

- Keep all credentials in the hosting provider's encrypted environment settings.
- Use TLS for PostgreSQL and Redis in production.
- Keep `WEB_ORIGIN` restricted to the actual frontend origin.
- Use a unique production JWT secret; rotate it if exposed.
- Do not promote a fan account to admin through public APIs.
- Apply database migrations deliberately and back up before production changes.
- Monitor database pool pressure, Redis availability, AI provider quota, request latency and WebSocket reconnects.
- The included tests are not a benchmark or proof of high-scale capacity.

## License

No license is granted unless a license file is added to this repository.
