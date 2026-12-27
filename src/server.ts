import { WebSocketServer, WebSocket } from "ws";
import { startDemo } from "./demo.js";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { env } from "./config/env.js";
import { chatBus } from "./lib/realtime/chat-bus.js";
import { redis, subscribe, subscriber, drain, draining } from "./infra.js";
import { frames } from "./active.js";
import { narrate, line } from "./live.js";
import { saveBall } from "./lib/server/ball-write.js";
const server = createServer(createApp());
const io = new Server(server, {
  path: "/ws",
  destroyUpgrade: false,
  cors: { origin: env.WEB_ORIGIN },
  maxHttpBufferSize: 16384,
});
if (redis) io.adapter(createAdapter(redis, subscribe(), { key: "krikbuzz" }));
const raw = new WebSocketServer({ noServer: true, maxPayload: 16384 });
const peers = new Map<string, WebSocket>();
function send(ws: WebSocket, value: unknown) {
  if (ws.bufferedAmount > 4 * 1024 * 1024) return ws.terminate();
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value));
}
function rawBroadcast(id: string, data: object) {
  for (const sid of feeds.get(id)?.cursors.keys() ?? []) {
    const ws = peers.get(sid);
    if (ws) send(ws, data);
  }
}
io.on("native", (id: string, data: object) => rawBroadcast(id, data));
function publish(id: string, type: string, data: object) {
  io.to("match:" + id).emit(type, data);
  const value = { ...data, type };
  rawBroadcast(id, value);
  if (redis) io.serverSideEmit("native", id, value);
}
chatBus.on("chat", (m) => publish(m.matchId, "chat", m));
server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/ws/" && url.searchParams.has("EIO")) return;
  if (!["/ws", "/ws/"].includes(url.pathname) || draining)
    return socket.destroy();
  raw.handleUpgrade(request, socket, head, (ws) => {
    const sid = randomUUID();
    ws.on("error", () => ws.terminate());
    const id = url.searchParams.get("matchId"),
      cursor = url.searchParams.get("since") ?? "0";
    if (
      !id ||
      id.length > 128 ||
      !/^\d+$/.test(cursor) ||
      !Number.isSafeInteger(+cursor)
    )
      return ws.close(1008);
    void prisma.match
      .findUnique({ where: { id }, select: { lastSeq: true } })
      .then((match) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!match || +cursor > match.lastSeq) return ws.close(1008);
        peers.set(sid, ws);
        const feed = feeds.get(id) ?? {
          cursors: new Map<string, number>(),
          busy: false,
          again: false,
        };
        feeds.set(id, feed);
        feed.cursors.set(sid, +cursor);
        ws.once("close", () => {
          peers.delete(sid);
          feed.cursors.delete(sid);
          if (!feed.cursors.size) feeds.delete(id);
        });
        void pump(id);
      })
      .catch(() => ws.close(1011));
  });
});

// Redis carries wakeups. Each process reads a single ordered DB stream per
// match for connected fans. A periodic check repairs dropped notifications.
type Feed = { cursors: Map<string, number>; busy: boolean; again: boolean };
const feeds = new Map<string, Feed>();
async function pump(id: string) {
  const feed = feeds.get(id);
  if (!feed) return;
  if (feed.busy) {
    feed.again = true;
    return;
  }
  feed.busy = true;
  try {
    do {
      feed.again = false;
      let since = Infinity;
      for (const cursor of feed.cursors.values())
        since = Math.min(cursor, since);
      if (!Number.isFinite(since)) break;
      const recipients = [...feed.cursors.keys()];
      const rows = await prisma.ballEvent.findMany({
        where: { matchId: id, seq: { gt: since } },
        orderBy: { seq: "asc" },
        take: 200,
      });
      for (const row of rows) {
        const { clientEventId, ...ball } = row;
        for (const sid of recipients) {
          const cursor = feed.cursors.get(sid);
          if (cursor === undefined) continue;
          if (row.seq <= cursor) continue;
          const ws = peers.get(sid);
          if (ws)
            send(ws, {
              type: "ball",
              ...ball,
              commentary: ball.commentary ?? line(row),
            });
          else
            io.sockets.sockets.get(sid)?.emit("ball", {
              type: "ball",
              ...ball,
              commentary: ball.commentary ?? line(row),
            });
          feed.cursors.set(sid, row.seq);
        }
      }
      if (rows.length === 200) feed.again = true;
    } while (feed.again && !draining);
  } catch {
    console.error("Replay query failed");
  } finally {
    feed.busy = false;
  }
}
io.on("wake", (id: string) => void pump(id));
io.on("connection", async (socket) => {
  const { matchId: id, since = "0" } = socket.handshake.query;
  if (
    typeof id !== "string" ||
    !id ||
    id.length > 128 ||
    typeof since !== "string" ||
    !/^\d+$/.test(since) ||
    !Number.isSafeInteger(+since)
  ) {
    socket.disconnect(true);
    return;
  }
  try {
    const match = await prisma.match.findUnique({
      where: { id },
      select: { lastSeq: true },
    });
    if (!match || +since > match.lastSeq) {
      socket.disconnect(true);
      return;
    }
    await socket.join("match:" + id);
    if (!socket.connected) return;
    const feed = feeds.get(id) ?? {
      cursors: new Map<string, number>(),
      busy: false,
      again: false,
    };
    feeds.set(id, feed);
    feed.cursors.set(socket.id, +since);
    socket.once("disconnect", () => {
      feed.cursors.delete(socket.id);
      if (!feed.cursors.size) feeds.delete(id);
    });
    void pump(id);
  } catch {
    socket.disconnect(true);
  }
});
const repair = setInterval(() => {
  for (const id of feeds.keys()) void pump(id);
}, 2500);
const tasks = new Set<Promise<void>>();
async function tick() {
  const matches = await prisma.match.findMany({
    where: {
      status: "LIVE",
      simulating: true,
      OR: [{ nextTick: null }, { nextTick: { lte: new Date() } }],
    },
    include: {
      innings: {
        orderBy: [{ cycleNumber: "desc" }, { inningsNumber: "desc" }],
        take: 2,
      },
    },
  });
  for (const m of matches) {
    if (draining) return;
    const i = frames(m.innings.reverse()).at(-1);
    if (!i) continue;
    const chance = Math.random(),
      wide = chance < 0.05,
      noBall = chance >= 0.05 && chance < 0.08,
      wicket = chance >= 0.08 && chance < 0.13;
    try {
      const b = await saveBall({
        matchId: m.id,
        inningsId: i.id,
        simulated: true,
        clientEventId: randomUUID(),
        batterId: i.strikerId ?? i.battingTeam + " batter " + (i.wickets + 1),
        bowlerId:
          i.currentBowlerId ??
          i.bowlingTeam + " bowler " + ((Math.floor(i.legalBalls / 6) % 5) + 1),
        batterRuns:
          wide || wicket
            ? 0
            : [0, 0, 1, 1, 2, 3, 4, 6][Math.floor(Math.random() * 8)]!,
        extraRuns: wide || noBall ? 1 : 0,
        extraType: wide ? "WIDE" : noBall ? "NO_BALL" : "NONE",
        isWicket: wicket,
        ...(wicket
          ? {
              dismissedBatterId:
                i.strikerId ?? i.battingTeam + " batter " + (i.wickets + 1),
              wicketType: "BOWLED" as const,
            }
          : {}),
      });
      if (!b.created) continue;
      void pump(m.id);
      if (redis) io.serverSideEmit("wake", m.id);
      const task = narrate(
        b,
        "inningsComplete" in b && !!b.inningsComplete,
        (event) => publish(m.id, "insight", event),
      ).catch(() => console.error("Insight persistence failed"));
      tasks.add(task);
      void task.finally(() => tasks.delete(task));
    } catch (e) {
      if (!(e instanceof Error && e.message === "Inactive tick"))
        console.error("Simulation tick failed", m.id);
    }
  }
}
let timer: NodeJS.Timeout;
async function loop() {
  try {
    await tick();
  } catch {
    console.error("Simulation query failed");
  }
  if (!draining)
    timer = setTimeout(() => {
      running = loop();
    }, 500);
}
let running: Promise<void> = Promise.resolve();
await prisma.$connect();
if (env.NODE_ENV !== "test" || process.env.AUTO_SIMULATE_DEMO === "true")
  await startDemo();
server.on("request", (req, res) => {
  const started = Date.now();
  res.once("finish", () => {
    if (res.statusCode >= 400 || Date.now() - started > 1000)
      console.warn(
        JSON.stringify({
          method: req.method,
          status: res.statusCode,
          ms: Date.now() - started,
        }),
      );
  });
});
server.listen(env.PORT, () => {
  console.log("Listening", env.PORT);
  running = loop();
});
async function shutdown() {
  if (draining) return;
  drain();
  clearTimeout(timer);
  clearInterval(repair);
  setTimeout(() => process.exit(1), 30000).unref();
  await running;
  await Promise.allSettled(tasks);
  for (const ws of raw.clients) ws.terminate();
  raw.close();
  await io.close();
  subscriber?.disconnect();
  redis?.disconnect();
  await prisma.$disconnect();
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void shutdown());
