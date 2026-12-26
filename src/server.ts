
import { createServer } from "node:http";
import { EventEmitter } from "node:events";
import { Server } from "socket.io";
import { chatBus } from "./lib/realtime/chat-bus.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { BallSimulator } from "./lib/cricket/simulator.js";

const app = createApp();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  path: "/ws",
  cors: {
    origin: env.WEB_ORIGIN,
    methods: ["GET", "POST"],
  },
});

// Internal event bus coordinates replay and live delivery.
const ballBus = new EventEmitter();

// Each connected socket has its own listener.
ballBus.setMaxListeners(0);

// Broadcast persisted chat messages to the relevant match room.
chatBus.on("chat", (message) => {
  io.to(`match:${message.matchId}`).emit("chat", message);
});

// Create exactly one simulator instance in this process.
const simulator = new BallSimulator("demo", (ball) => {
  ballBus.emit("ball", {
    type: "ball",
    ...ball,
  });
});

io.on("connection", async (socket) => {
  const matchId = socket.handshake.query.matchId;
  const sinceValue = socket.handshake.query.since ?? "0";

  if (typeof matchId !== "string" || !matchId.trim()) {
    socket.disconnect(true);
    return;
  }

  const since = Number(sinceValue);

  if (!Number.isSafeInteger(since) || since < 0) {
    socket.disconnect(true);
    return;
  }

  try {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });

    if (!match) {
      socket.disconnect(true);
      return;
    }

    let replayComplete = false;
    let lastDeliveredSeq = since;

    const pendingEvents: Array<Record<string, unknown>> = [];

    const handleBall = (event: Record<string, unknown>) => {
      if (event.matchId !== matchId) return;

      const seq = Number(event.seq);

      if (!Number.isSafeInteger(seq) || seq <= lastDeliveredSeq) {
        return;
      }

      if (!replayComplete) {
        pendingEvents.push(event);
        return;
      }

      socket.emit("ball", event);
      lastDeliveredSeq = seq;
    };
    await socket.join(`match:${matchId}`);

    // Subscribe before querying history to avoid missing new events.
    ballBus.on("ball", handleBall);

    socket.once("disconnect", () => {
      ballBus.off("ball", handleBall);
    });

    const replay = await prisma.ballEvent.findMany({
      where: {
        matchId,
        seq: { gt: since },
      },
      orderBy: { seq: "asc" },
    });

    for (const ball of replay) {
      if (ball.seq <= lastDeliveredSeq) continue;

      socket.emit("ball", {
        type: "ball",
        ...ball,
      });

      lastDeliveredSeq = ball.seq;
    }

    // Reconcile events received while replay was loading.
    pendingEvents
      .filter((event) => Number(event.seq) > lastDeliveredSeq)
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .forEach((event) => {
        socket.emit("ball", event);
        lastDeliveredSeq = Number(event.seq);
      });

    replayComplete = true;

    console.log(
      `Socket connected: match=${matchId}, since=${since}, replayed=${replay.length}`,
    );
  } catch (error) {
    console.error("Socket replay failed:", error);
    socket.disconnect(true);
  }
});

// Start the simulator only after the HTTP server is listening.
httpServer.listen(env.PORT, () => {
  console.log(`Krikbuzz API listening on port ${env.PORT}`);
  simulator.start();
});

// Graceful shutdown.
let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`${signal} received; closing server`);

  simulator.stop();

  io.close(() => {
    void prisma
      .$disconnect()
      .then(() => {
        console.log("Database disconnected. Shutdown complete.");
        process.exit(0);
      })
      .catch((error) => {
        console.error("Database shutdown failed:", error);
        process.exit(1);
      });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
