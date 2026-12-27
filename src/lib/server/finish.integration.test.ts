import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { saveBall } from "./ball-write.js";
import { frames } from "../../active.js";
if (process.env.NODE_ENV !== "test") throw Error("Test database required");
test("legacy seed, final legal ball, tie, winning extra, retry and closed match", async () => {
  const id = randomUUID();
  try {
    const m = await prisma.match.create({
      data: {
        id,
        status: "LIVE",
        homeTeam: "A",
        awayTeam: "B",
        innings: {
          create: [
            {
              battingTeam: "A",
              bowlingTeam: "B",
              inningsNumber: 1,
              legalBalls: 119,
            },
            { battingTeam: "B", bowlingTeam: "A", inningsNumber: 2 },
          ],
        },
      },
      include: { innings: { orderBy: { inningsNumber: "asc" } } },
    });
    const [one, two] = m.innings;
    assert.ok(one && two);
    assert.equal(frames(m.innings).length, 1);
    const input = {
      matchId: id,
      inningsId: one.id,
      clientEventId: randomUUID(),
      isWicket: false,
      extraType: "NONE" as const,
      batterRuns: 1,
      extraRuns: 0,
    };
    await saveBall(input);
    assert.equal(await prisma.innings.count({ where: { matchId: id } }), 2);
    await saveBall({
      ...input,
      inningsId: two.id,
      clientEventId: randomUUID(),
    });
    assert.equal(
      (await prisma.match.findUniqueOrThrow({ where: { id } })).status,
      "LIVE",
    );
    const winner = {
      ...input,
      inningsId: two.id,
      batterRuns: 0,
      extraRuns: 1,
      extraType: "WIDE" as const,
      clientEventId: randomUUID(),
    };
    const pair = await Promise.all([saveBall(winner), saveBall(winner)]);
    assert.equal(pair.filter((x) => x.created).length, 1);
    const result = await prisma.match.findUniqueOrThrow({ where: { id } });
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.lastSeq, 3);
    await assert.rejects(saveBall({ ...winner, clientEventId: randomUUID() }));
  } finally {
    await prisma.match.deleteMany({ where: { id } });
    await prisma.$disconnect();
  }
});
