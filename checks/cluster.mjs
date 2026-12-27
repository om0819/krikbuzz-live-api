import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { SignJWT } from "jose";
import { prisma } from "../dist/lib/prisma.js";
if (
  process.env.NODE_ENV !== "test" ||
  !process.env.REDIS_URL ||
  !["localhost", "127.0.0.1"].includes(
    new URL(process.env.TEST_DIRECT_URL).hostname,
  ) ||
  !["localhost", "127.0.0.1"].includes(new URL(process.env.REDIS_URL).hostname)
)
  throw Error("Use disposable local PostgreSQL and Redis");
const id = randomUUID(),
  email = id + "@example.test",
  base = "/matches/" + id;
const ports = [14901, 14902];
const processes = [],
  clients = [];
let token;
async function until(fn) {
  for (let n = 0; n < 450; n++) {
    if (await fn()) return;
    await wait(100);
  }
  throw Error("Timed out: " + fn);
}
async function api(i, path, body, t = token) {
  const r = await fetch("http://127.0.0.1:" + ports[i] + "/api" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + t,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  return { ...(await r.json()), status: r.status };
}
const delays = [];
function native(i, since, measure = false) {
  const ws = new WebSocket(
    "ws://127.0.0.1:" + ports[i] + "/ws?matchId=" + id + "&since=" + since,
  );
  const seq = [];
  clients.push({ disconnect: () => ws.close() });
  ws.onmessage = ({ data }) => {
    const b = JSON.parse(data);
    if (b.type === "ball") {
      seq.push(b.seq);
      if (measure) delays.push(Date.now() - Date.parse(b.occurredAt));
    }
  };
  return { seq, ws };
}
function connect(i, since, measure = false) {
  const s = io("http://127.0.0.1:" + ports[i], {
    path: "/ws",
    query: { matchId: id, since },
    transports: ["websocket"],
    forceNew: true,
  });
  clients.push(s);
  const seq = [],
    chat = [];
  s.on("ball", (b) => {
    seq.push(b.seq);
    if (measure) delays.push(Date.now() - Date.parse(b.occurredAt));
  });
  s.on("chat", (m) => chat.push(m.text));
  return { seq, chat, s };
}
try {
  await prisma.match.create({
    data: {
      id,
      homeTeam: "India",
      awayTeam: "Australia",
      status: "LIVE",
      innings: {
        create: {
          inningsNumber: 1,
          battingTeam: "India",
          bowlingTeam: "Australia",
        },
      },
    },
  });
  for (const port of ports)
    processes.push(
      spawn(
        process.execPath,
        ["--import", "./checks/mock.mjs", "dist/server.js"],
        {
          stdio: "inherit",
          env: {
            ...process.env,
            PORT: String(port),
            GROQ_API_KEY: "test-mock",
            AUTO_SIMULATE_DEMO: "false",
          },
        },
      ),
    );
  for (const i of [0, 1])
    await until(
      async () =>
        await api(i, "/ready")
          .then((r) => r.status === 200)
          .catch(() => false),
    );
  const signup = await api(0, "/auth/signup", {
    name: "Fan",
    email,
    password: "test-password",
  });
  assert.equal(signup.status, 201);
  token = signup.token;
  const login = await api(1, "/auth/login", {
    email,
    password: "test-password",
  });
  assert.equal(login.status, 200);
  assert.equal(login.user.id, signup.user.id);
  assert.equal(
    (await api(0, "/auth/me", undefined, login.token)).user.role,
    "FAN",
  );
  assert.equal(
    (await api(0, base + "/chat", { text: "x".repeat(501) })).status,
    400,
  );

  const sim = base + "/simulate";
  assert.equal((await api(1, sim, {})).status, 403);
  assert.equal((await api(1, sim, {}, "invalid")).status, 401);
  const expired = await new SignJWT({ role: "FAN" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(signup.user.id)
    .setExpirationTime(1)
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  assert.equal((await api(0, sim, {}, expired)).status, 401);
  const votes = await Promise.all(
    [0, 1].map((i) =>
      api(i, base + "/predictions", { bucket: "0-5", innings: 1, over: 1 }),
    ),
  );
  assert.deepEqual(votes.map((x) => x.status).sort(), [201, 409]);
  const a = connect(0, 0),
    b = connect(1, 0);
  await until(() => a.s.connected && b.s.connected);
  await wait(350);
  for (let j = 0; j < 6; j++) {
    const res = await api(j % 2, base + "/chat", {
      text: j === 0 ? "blocked" : "shot" + j,
    });
    assert.equal(
      res.status,
      [422, 201, 201, 201, 201, 429][j],
      JSON.stringify(res),
    );
  }
  await until(() => a.chat.length === 4 && b.chat.length === 4);
  assert.equal((await api(1, base + "/chat")).messages.length, 4);
  const viewers = Array.from({ length: 50 }, (_, j) => native(j % 2, 0, true));
  await until(() => viewers.every((v) => v.ws.readyState === 1));
  await wait(300);
  await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
  for (const i of [0, 1]) assert.equal((await api(i, sim, {})).status, 200);
  await until(() => a.seq.length && b.seq.length);
  b.s.disconnect();
  await until(() => a.seq.length >= 2);
  const c = connect(1, 1),
    recovered = native(0, 1);
  await until(() => c.seq.length >= 2);
  await until(() => recovered.seq.length >= 2);
  assert.deepEqual(recovered.seq, [2, 3]);
  assert.deepEqual(c.seq, [2, 3]);
  assert.deepEqual(a.seq, [1, 2, 3]);
  assert.equal((await api(0, sim, { action: "stop" })).status, 200);
  await until(() => viewers.every((v) => v.seq.length >= 3));
  for (const v of viewers) assert.deepEqual(v.seq, [1, 2, 3]);
  console.log(
    "50 raw WS fans, 3 live balls each, max local latency (ms)",
    Math.max(...delays),
  );
  assert.ok(Math.max(...delays) < 1000);
  const balls = (await api(1, base + "/balls")).balls;
  assert.ok(
    new Date(balls[2].occurredAt) - new Date(balls[0].occurredAt) > 3500,
  );
  const stats = await api(1, base + "/stats");
  assert.equal(
    Object.values(stats.innings[0].batting).reduce((sum, p) => sum + p.runs, 0),
    balls.reduce((sum, b) => sum + b.batterRuns, 0),
  );
  assert.equal(
    Object.values(stats.innings[0].bowling).reduce(
      (sum, p) => sum + p.legalBalls,
      0,
    ),
    balls.filter((b) => b.isLegal).length,
  );
  assert.ok((await api(1, base + "/ask", { question: "score" })).supported);
  assert.equal(
    (await api(0, base + "/ask", { question: "weather" })).supported,
    false,
  );
  const top = await api(0, base + "/ask", {
    question: "Who is the top scorer?",
  });
  assert.equal(top.supported, true);
  assert.ok(top.answer.includes("batter"));
  console.log("Cluster test passed");
} finally {
  clients.forEach((c) => c.disconnect());
  await Promise.all(
    processes.map(
      (p) =>
        new Promise((resolve) => {
          if (p.exitCode !== null) return resolve();
          p.once("exit", resolve);
          p.kill();
        }),
    ),
  );
  await prisma.match.deleteMany({ where: { id } });
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
}
