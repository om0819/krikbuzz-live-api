import { createServer } from "node:http";
import { Server } from "socket.io";
import { createApp } from "./app.js";
import { env } from "./config/env.js";

const app = createApp();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  path: "/ws",
  cors: {
    origin: env.WEB_ORIGIN,
    methods: ["GET", "POST"],
  },
});

io.on("connection", (socket) => {
  // Match rooms and ordered replay are implemented in the realtime phase.
  socket.emit("connection:ready", { connected: true });
});

httpServer.listen(env.PORT, () => {
  console.log(`Krikbuzz API listening on port ${env.PORT}`);
});

function shutdown(signal: string) {
  console.log(`${signal} received; closing server`);
  io.close(() => {
    httpServer.close(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
