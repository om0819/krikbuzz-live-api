import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { retryDb, aiFailure } from "../../recovery.js";
import { saveBall } from "./ball-write.js";
if (process.env.NODE_ENV !== "test") throw Error("Test DB required");
test("retry after losing commit acknowledgement stores exactly one ball", async () => {
  const id = randomUUID();
  try {
    const match = await prisma.match.create({
      data: {
        id,
        status: "LIVE",
        simulating: true,
        homeTeam: "India",
        awayTeam: "Australia",
        innings: {
          create: {
            battingTeam: "India",
            bowlingTeam: "Australia",
            inningsNumber: 1,
          },
        },
      },
      include: { innings: true },
    });
    const input = {
      matchId: id,
      inningsId: match.innings[0]!.id,
      clientEventId: randomUUID(),
      expectedSeq: 0,
      simulated: true,
      batterRuns: 4,
      extraRuns: 0,
      extraType: "NONE" as const,
      isWicket: false,
    };
    let calls = 0;
    const result = await retryDb(async () => {
      const ball = await saveBall(input);
      if (++calls === 1)
        throw Object.assign(Error("Server has closed the connection."), {
          code: "P1017",
        });
      return ball;
    });
    assert.equal(calls, 2);
    assert.equal(result.seq, 1);
    assert.equal(await prisma.ballEvent.count({ where: { matchId: id } }), 1);
    assert.equal(
      (
        await prisma.innings.findUniqueOrThrow({
          where: { id: input.inningsId },
        })
      ).runs,
      4,
    );
    await prisma.match.update({ where: { id }, data: { nextTick: null } });
    await assert.rejects(
      saveBall({ ...input, clientEventId: randomUUID() }),
      /Inactive tick/,
    );
  } finally {
    await prisma.match.deleteMany({ where: { id } });
    await prisma.$disconnect();
  }
});
test("bounded retries only for transient failures", async () => {
  let n = 0;
  await assert.rejects(
    retryDb(async () => {
      n++;
      throw Error("ECONNRESET");
    }),
  );
  assert.equal(n, 3);
  await assert.rejects(
    retryDb(async () => {
      n++;
      throw Error("Bad input");
    }),
  );
  assert.equal(n, 4);
});
test("rate limits respect retry-after without leaking provider payloads", () => {
  assert.deepEqual(
    aiFailure({
      status: 429,
      headers: new Headers({ "retry-after": "60" }),
      message: "private",
      error: { error: { code: "rate_limit_exceeded" } },
    }),
    { status: 429, code: "rate_limit_exceeded", cooldown: 60 },
  );
});
