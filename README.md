# Krikbuzz Live

Mobile T20 match centre with persisted ball replay, predictions, leaderboards, moderated fan chat and grounded match questions. One Node process serves the built web client and API. The default page opens the live demo.

## Quick start

Use Node 24, npm, PostgreSQL and a Groq account. Redis is required for production and multi-instance tests. Use a dedicated database. The repository includes the original migrations and one additive migration. Keep your local .env outside Git.

1. Copy .env.example to .env only if no .env already exists. Fill in the URLs for a PostgreSQL database you created. The application uses DIRECT_URL in development, DATABASE_URL in production and TEST_DIRECT_URL for tests. Prisma CLI uses DIRECT_URL outside tests. Set WEB_ORIGIN to the actual browser origin with no trailing slash.
2. Generate a private JWT_SECRET locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Never use literals from source history. Set GROQ_API_KEY and GROQ_MODEL. The default is openai/gpt-oss-20b. Confirm your provider supports strict JSON schema moderation. Without a working key, sending chat returns 503 and match text uses deterministic fallbacks. Set REDIS_URL to a dedicated TCP Redis instance or omit it locally.
3. Run the following from the project root. The setup script installs dependencies from both lockfiles. Review migrations and back up existing data before deploying them.

```sh
npm run setup
npm run build
npm run db:deploy
npm start
```

Open http://localhost:4000. The server initializes demo on startup, including on a blank database. No seed, admin login or manual start request is needed. Keep only this server entry point running. Legacy development scripts such as repair-demo, test-ball-write and start-clean-cycle can modify history and are unnecessary.

## Railway, Neon and Upstash

Use the existing GitHub repository root as a single Railway service. railway.json defines installation, build, migration, start and readiness. Ensure the build image includes Node 24, npm, OpenSSL and development tools. Expose a public HTTPS domain with WebSocket upgrades and disable idle sleep. For an existing installation stop old simulator processes before switching versions.

- Set NODE_ENV=production, WEB_ORIGIN to the public HTTPS origin, DATABASE_URL to pooled Neon and DIRECT_URL to the non-pooled connection for the same database. Use sslmode=require or verify-full. Provide DIRECT_URL at build time as well as migration time. Use a staging branch first.
- Configure JWT_SECRET and GROQ_API_KEY as private variables. Verify the chosen model and rate allowance for continuous deliveries plus moderation. Never expose secrets in VITE variables. Leave VITE_API_URL and VITE_SAMPLE unset on the integrated build.
- Set REDIS_URL to the Upstash rediss:// TCP endpoint. Use an isolated Redis database per environment. Pub/Sub, sorted sets, TIME and EVAL are needed. Configure TRUST_PROXY_HOPS only after verifying the exact trusted proxy chain. Without proxy configuration a shared proxy IP may share auth or ask limits.
- Check /api/health and /api/ready. Run `node checks/live.mjs https://YOUR-OWN-DOMAIN` on a clock-synced computer against your deployment. It checks 50 native WebSocket clients, six balls each, cadence, replay and REST parity. The first two balls are excluded from latency to allow connection setup. Check a real account, a benign chat message, rejection of abuse, commentary and top scorer manually with the live provider. Submit the public app URL alongside your repository URL if the evaluator asks for them.
- Review logs for slow requests and errors. Monitor provider quotas, Redis connections, CPU, database pool wait and p99 delivery time. Confirm backup retention and test restoring a Neon branch before a live migration. Keep the previous release available. Do not reset a production database.

## Tests

Use a disposable empty local test database and separate local Redis. Do not point tests at development or production data. Set NODE_ENV=test for both migration and tests. Set TEST_DIRECT_URL and DATABASE_URL to the disposable PostgreSQL URL. Provide a private test JWT_SECRET and set REDIS_URL. Install Chromium and set CHROME to its full executable path if it differs from /usr/bin/chromium. The browser checks use a sandbox-disabled headless Chromium only for the isolated local fixtures. Run the following after setup.

```sh
npm run db:deploy
npm run test:all
```

The suite builds, runs scoring and persistence tests, then runs two API instances, a mobile browser test and a frontend fixture test. Ports 14901–14903 and 4181–4182 must be free. The demo test requires no existing demo row. The tests use a local Groq response fixture in child processes. The duplicate-prediction test intentionally triggers a unique constraint log and HTTP 409. Reset NODE_ENV to development afterwards.

## HTTP and socket contract

- GET /api/health and /api/ready provide liveness and dependency readiness.
- POST /api/auth/signup accepts name, email and password. POST /api/auth/login accepts email and password. Both return token and user. GET /api/auth/me verifies the bearer token. Signup always creates a fan. To test admin access, promote a dedicated test account in the test database with a trusted database console. The server checks the current database role on every protected request.
- GET /api/matches returns recent innings, simulation state and the latest available summary. GET /api/matches/:id/balls?since=0 returns every delivery after the supplied integer in order. GET /api/matches/:id/stats derives player figures by innings. Demo names are synthetic.
- Connect to /ws?matchId=demo&since=0 using a native WebSocket or use Socket.IO path /ws with the same query. Ball messages have type ball and a strictly increasing per-match seq. Chat and insight events are separate. Filter by type and only advance the ball cursor for processed balls. Commentary may be enriched later by an insight event.
- POST /api/matches/:id/predictions accepts innings and over as one-based numbers and bucket as 0-5, 6-10 or 11+. GET /api/matches/:id/leaderboard ranks fans by total points with deterministic tie-breaking.
- POST /api/matches/:id/chat accepts text up to 500 characters. A fan may submit five attempts in ten seconds. A moderation rejection returns 422. GET the same path for history. To page backward send before and beforeId from the oldest row together. Reconnect refreshes recent chat.
- POST /api/matches/:id/ask accepts question. Try “Who is the top scorer?”, “How many sixes?” or “What is the score?”. Returns answer, supported and seq.
- POST /api/matches/:id/simulate requires an admin bearer token. Use {} or {"action":"start"} or {"action":"stop"}. The always-live demo cannot be stopped by this route. Other matches finish normally.

## Walkthrough

**Replay and ordering.** Ball writes and prediction submissions lock the same PostgreSQL match row. Sequence allocation, delivery persistence, score updates, transitions and settlement share a transaction. Redis sends wakeups after commit. A single reader per active match per process scans ordered batches from the lowest local cursor. Each socket has its own cursor. New sockets joining during an in-flight read start on the next pass. Wakeups during a pass schedule another read. A periodic reconciliation poll recovers missed notifications. The browser reconnects with its last sequence. Native clients reconnect with their own last processed seq.

**Scoring.** Six legal balls make an over. Wides and no-balls still lock a prediction on delivery. The database enforces one pick per fan per innings and over. Settlement includes extras and a final partial over. Exact predictions earn 10 points, neighboring buckets earn 3. A successful chase, ten wickets or 120 legal balls ends the innings. Demo starts a new cycle atomically and preserves prior sequences. Its target tick interval is about two seconds. Database stalls, lost Redis wakeups and host suspension can exceed the timing targets.

**AI boundaries.** The simulator publishes without awaiting Groq. Delivery commentary is generated using an allowed vocabulary built from one ball. The server validates the complete line before saving it. Model failures return a factual description. Questions map to an allowlist of facts, with model classification for paraphrases. Scores, ties and batting totals are computed in code. Unknown intents are refused. A classifier can still misunderstand a question. Summaries use a constrained model-selected sentence plus three calculated highlights. Enrichment is asynchronous and can be lost on abrupt shutdown. Chat moderation fails closed.

**At 100,000 fans.** Each client currently refreshes match and leaderboard endpoints after a ball. This burst of reads would likely exhaust the database pool before the simulator runs out of CPU. Publish a versioned score snapshot and leaderboard delta once per match, cache snapshots, paginate replay and isolate slow clients. Scale socket workers horizontally, partition by match and use a durable event stream for replay. Add a durable bounded AI queue, backpressure and tail-latency monitoring. The included small tests do not establish that scale.

**Mobile features.** The app caches a timestamped public scorecard for offline reload after a successful visit over HTTPS or localhost. It does not cache private API responses. Voice input is available in browsers exposing speech recognition and can use the browser provider's speech service. Wicket push notifications are not included.
