import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { prisma } from "../dist/lib/prisma.js";
import { chromium } from "../web/node_modules/playwright-core/index.mjs";
import { randomUUID } from "node:crypto";
if (
  process.env.NODE_ENV !== "test" ||
  !["127.0.0.1", "localhost"].includes(
    new URL(process.env.TEST_DIRECT_URL).hostname,
  )
)
  throw Error("Use empty disposable local test database");
const origin = "http://127.0.0.1:14903";
const email = randomUUID() + "@example.test";
let server,
  browser,
  owned = false;
async function poll(fn) {
  for (let i = 0; i < 240; i++) {
    if (await fn()) return;
    await wait(200);
  }
  throw Error("Timeout " + fn);
}
try {
  await prisma.match.create({
    data: {
      id: "demo",
      status: "LIVE",
      homeTeam: "India",
      awayTeam: "Australia",
      innings: {
        create: [
          {
            inningsNumber: 1,
            battingTeam: "India",
            bowlingTeam: "Australia",
            legalBalls: 120,
            runs: 200,
          },
          {
            inningsNumber: 2,
            battingTeam: "Australia",
            bowlingTeam: "India",
            legalBalls: 119,
            runs: 150,
          },
        ],
      },
    },
  });
  owned = true;
  server = spawn(
    process.execPath,
    ["--import", "./checks/mock.mjs", "dist/server.js"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        PORT: "14903",
        WEB_ORIGIN: origin,
        AUTO_SIMULATE_DEMO: "true",
        GROQ_API_KEY: "test-mock",
      },
    },
  );
  await poll(() =>
    fetch(origin + "/api/health")
      .then((r) => r.ok)
      .catch(() => false),
  );
  const get = async (path) => (await fetch(origin + "/api/" + path)).json();
  assert.deepEqual(await get("health"), { status: "ok" });
  await poll(async () => {
    const m = (await get("matches")).matches.find((x) => x.id === "demo");
    return m.innings.at(-1).cycleNumber === 2 && m.summary && m.lastSeq >= 3;
  });
  const { balls } = await get("matches/demo/balls?since=0");
  assert.deepEqual(
    balls.map((x) => x.seq),
    balls.map((_, i) => i + 1),
  );
  assert.deepEqual(
    (await get("matches/demo/balls?since=1")).balls
      .slice(0, balls.length - 1)
      .map((b) => b.seq),
    balls.slice(1).map((b) => b.seq),
  );
  assert.ok(balls[0].commentary);
  console.log("Demo loop, commentary, highlights, replay passed");
  browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const p = await context.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(45000);
  await p.goto(origin);
  await p.locator(".event").first().waitFor();
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "Connected",
  );
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.click("#account");
  await p.click("#toggle");
  await p.fill("[name=name]", "Test Fan");
  await p.fill("[name=email]", email);
  await p.fill("[name=password]", "Local-only-check");
  await p.click("#auth button");
  await p.locator("#account", { hasText: "Test Fan" }).waitFor();
  await p.fill("#compose input", "Nice shot!");
  await p.press("#compose input", "Enter");
  await p.getByText("Nice shot!", { exact: true }).waitFor();
  await p.click("#question");
  await p.getByText("Top scorer", { exact: true }).click();
  await p.locator("output", { hasText: "runs this match" }).waitFor();
  await p.click("#close");
  await p.click("[data-tab=Predictions]");
  await p.check('[value="6-10"]');
  await p.click("#vote button");
  await p.getByText(/Your pick/).waitFor();
  await p.waitForFunction(
    () =>
      !!navigator.serviceWorker.controller ||
      navigator.serviceWorker.getRegistration().then((r) => !!r?.active),
  );
  await context.setOffline(true);
  await p.reload();
  await p.getByText("Offline scorecard", { exact: true }).waitFor();
  await p.getByText("India vs Australia", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Integrated mobile signup, chat, ask, predictions, offline scorecard passed",
  );
} finally {
  await browser?.close();
  if (server && server.exitCode === null)
    await new Promise((resolve) => {
      server.once("exit", resolve);
      server.kill();
    });
  if (owned) await prisma.match.deleteMany({ where: { id: "demo" } });
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
}
