
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { createApp } from "../app.js";
import { prisma } from "../lib/prisma.js";

if (process.env.NODE_ENV !== "test") {
  throw new Error(
    "Integration tests require NODE_ENV=test. Refusing to run.",
  );
}

const suffix = randomUUID();
const matchId = `leaderboard-test-${suffix}`;

const emails = [
  `leader-a-${suffix}@example.test`,
  `leader-b-${suffix}@example.test`,
  `leader-c-${suffix}@example.test`,
];

const userIds: string[] = [];

let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  // Delete only records created by this test.
  await prisma.match.deleteMany({
    where: { id: matchId },
  });

  if (userIds.length > 0) {
    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
  }

  await prisma.$disconnect();
});

test("leaderboard returns correct points, counts and deterministic ranks", async () => {
  // Create three isolated fans.
  const users = await Promise.all(
    emails.map((email, index) =>
      prisma.user.create({
        data: {
          name: `Leaderboard Test Fan ${index + 1}`,
          email,
          passwordHash: "integration-test-only",
          role: "FAN",
        },
      }),
    ),
  );

  userIds.push(...users.map((user) => user.id));

  // Create an isolated live match.
  await prisma.match.create({
    data: {
      id: matchId,
      homeTeam: "Leaderboard Home",
      awayTeam: "Leaderboard Away",
      status: "LIVE",
    },
  });

  const innings = await prisma.innings.create({
    data: {
      matchId,
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeam: "Leaderboard Home",
      bowlingTeam: "Leaderboard Away",
    },
  });

  // Fan A: 10 points.
  // Fan B: 3 + 10 = 13 points.
  // Fan C: 10 points.
  await prisma.prediction.createMany({
    data: [
      {
        userId: users[0].id,
        inningsId: innings.id,
        overNumber: 1,
        predictedBucket: "ZERO_TO_FIVE",
        actualBucket: "ZERO_TO_FIVE",
        points: 10,
        settledAt: new Date(),
      },
      {
        userId: users[1].id,
        inningsId: innings.id,
        overNumber: 1,
        predictedBucket: "SIX_TO_TEN",
        actualBucket: "ZERO_TO_FIVE",
        points: 3,
        settledAt: new Date(),
      },
      {
        userId: users[1].id,
        inningsId: innings.id,
        overNumber: 2,
        predictedBucket: "ZERO_TO_FIVE",
        actualBucket: "ZERO_TO_FIVE",
        points: 10,
        settledAt: new Date(),
      },
      {
        userId: users[2].id,
        inningsId: innings.id,
        overNumber: 1,
        predictedBucket: "ZERO_TO_FIVE",
        actualBucket: "ZERO_TO_FIVE",
        points: 10,
        settledAt: new Date(),
      },
    ],
  });

  // Start the API without starting the simulator.
  const app = createApp();
  server = app.listen(0);

  await new Promise<void>((resolve, reject) => {
    server!.once("listening", resolve);
    server!.once("error", reject);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server port");
  }

  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/matches/${matchId}/leaderboard`,
  );

  assert.equal(response.status, 200);

  const body = await response.json() as {
    leaderboard: Array<{
      rank: number;
      user: { id: string; name: string } | null;
      points: number;
      predictions: number;
    }>;
  };

  const leaderboard = body.leaderboard;

  // Three fans should appear.
  assert.equal(leaderboard.length, 3);

  // Correct aggregate totals, highest first.
  assert.deepEqual(
    leaderboard.map((entry) => entry.points),
    [13, 10, 10],
  );

  // Current implementation uses sequential ranks.
  assert.deepEqual(
    leaderboard.map((entry) => entry.rank),
    [1, 2, 3],
  );

  // Tied fans are ordered deterministically by userId.
  const tiedUsers = leaderboard.slice(1, 3);

  assert.deepEqual(
    tiedUsers.map((entry) => entry.user?.id),
    [users[0].id, users[2].id].sort(),
  );

  // Fan B has two predictions totaling 13 points.
  const fanB = leaderboard.find(
    (entry) => entry.user?.id === users[1].id,
  );

  assert.ok(fanB);
  assert.equal(fanB.points, 13);
  assert.equal(fanB.predictions, 2);

  // All user names should be returned.
  assert.ok(
    leaderboard.every(
      (entry) =>
        entry.user?.name.startsWith("Leaderboard Test Fan"),
    ),
  );
});