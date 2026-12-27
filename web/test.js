import { createServer } from "node:http";
import { Server } from "socket.io";
import { chromium } from "playwright-core";
import { createServer as vite } from "vite";
import { sample } from "./data.js";
import assert from "node:assert/strict";
const user = { id: "one", name: "Tester", role: "FAN" };
const messages = [];
let vote;
const http = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization,content-type");
  res.setHeader("Content-Type", "application/json");
  if (req.method === "OPTIONS") return res.end();
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || "{}");
  const path = req.url.split("?")[0].split("/").pop();
  let result = {
    ask:{answer:"India 156/3"},
    health: { status: "ok" },
    matches: { matches: [sample[0]] },
    balls: { balls: sample[0].balls },
    chat: { messages },
    leaderboard: {
      leaderboard: [{ rank: 1, user, points: 20, predictions: 3 }],
    },
    login: { user, token: "test" },
    me: { user },
  }[path];
  if (req.method === "POST" && path === "chat") {
    if (body.text === "blocked") {
      res.statusCode = 422;
      result = { error: "Rejected by moderation" };
    } else {
      const message = { id: "1", text: body.text, createdAt: new Date(), user };
      messages.push(message);
      io.emit("chat", message);
      result = { message };
    }
  }
  if (path === "predictions") {
    vote = body;
    result = { prediction: vote };
  }
  res.end(JSON.stringify(result));
});
const io = new Server(http, { path: "/ws", cors: { origin: "*" } });
http.listen(4182, "127.0.0.1");
let connections = [];
io.on("connection", (s) => {
  connections.push(s.handshake.query.since);
  const ball = {
    ...sample[0].balls.at(-1),
    seq: connections.length + 8,
    ballNumber: connections.length + 2,
  };
  s.emit("ball", ball);
  s.emit("ball", ball);
  if (connections.length === 1) setTimeout(() => s.conn.close(), 350);
});
process.env.VITE_API_URL = "http://127.0.0.1:4182";
const app = await vite({
  server: { host: "127.0.0.1", port: 4181, strictPort: true },
});
await app.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(60000);
  p.on("pageerror", console.error);
  await p.goto("http://127.0.0.1:4181");
  await p.locator(".event").nth(9).waitFor();
  assert.deepEqual(connections, ["8", "9"]);
  assert.equal(await p.locator(".event").count(), 10);
  await p.click("#account");
  await p.fill("[name=email]", "fan@example.com");
  await p.fill("[name=password]", "testpassword");
  await p.click("#auth button");
  await p.getByText("Tester", { exact: true }).waitFor();
  for (const t of ["blocked", "Nice shot"]) {
    await p.fill("#compose input", t);
    await p.press("#compose input", "Enter");
    await p.getByText(t === "blocked" ? "Rejected by moderation" : t).waitFor();
  }
  assert.equal(await p.locator(".msg").count(), 1);
  await p.click("[data-tab=Predictions]");
  await p.check('[value="6-10"]');
  await p.click("#vote button");
  await p.getByText(/Your pick/).waitFor();
  assert.deepEqual(vote, { bucket: "6-10", innings: 2, over: 19 });
  await p.click("[data-tab=Leaderboard]");
  await p.getByText("20", { exact: true }).waitFor();
  await p.click("[data-tab=Scorecard]");
  await p.locator(".stats").first().waitFor();
  await p.click("#question");
  await p.click("#suggest button");
  await p.getByText(/India 156/).waitFor();
  console.log("Passed contract smoke tests");
} finally {
  await browser.close();
  await app.close();
  io.close();
  http.close();
}
