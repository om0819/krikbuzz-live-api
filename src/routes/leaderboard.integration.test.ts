import { redis } from "../infra.js";

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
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
  `leaderboard-a-${suffix}@example.test`,
  `leaderboard-b-${suffix}@example.test`,
  `leaderboard-c-${suffix}@example.test`,
];

const userIds: string[] = [];

let server: Server | undefined;
let baseUrl: string | undefined;

after(async () => {
  if (server?.listening) {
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
  redis?.disconnect();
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

  // Explicitly verify all three users exist.
  assert.equal(users.length, 3);

  const [fanA, fanB, fanC] = users;

  assert.ok(fanA);
  assert.ok(fanB);
  assert.ok(fanC);

  userIds.push(...users.map((user) => user.id));

  // Create a dedicated match.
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

  // Create predictions:
  // Fan A = 10 points (1 prediction)
  // Fan B = 13 points (2 predictions)
  // Fan C = 10 points (1 prediction)
  await prisma.prediction.createMany({
    data: [
      {
        userId: fanA.id,
        inningsId: innings.id,
        overNumber: 1,
        predictedBucket: "ZERO_TO_FIVE",
        actualBucket: "ZERO_TO_FIVE",
        points: 10,
        settledAt: new Date(),
      },
      {
        userId: fanB.id,
        inningsId: innings.id,
        overNumber: 1,
        predictedBucket: "SIX_TO_TEN",
        actualBucket: "ZERO_TO_FIVE",
        points: 3,
        settledAt: new Date(),
      },
      {
        userId: fanB.id,
        inningsId: innings.id,
        overNumber: 2,
        predictedBucket: "ZERO_TO_FIVE",
        actualBucket: "ZERO_TO_FIVE",
        points: 10,
        settledAt: new Date(),
      },
      {
        userId: fanC.id,
        inningsId: innings.id,
        overNumber: 1,
        predictedBucket: "ZERO_TO_FIVE",
        actualBucket: "ZERO_TO_FIVE",
        points: 10,
        settledAt: new Date(),
      },
    ],
  });

  // Start an ephemeral HTTP server.
  const app = createApp();
  server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    server!.once("error", reject);

    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();

      if (!address || typeof address === "string") {
        reject(new Error("Failed to obtain test server address"));
        return;
      }

      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });

  assert.ok(baseUrl);

  // Request the leaderboard endpoint.
  const response = await fetch(
    `${baseUrl}/api/matches/${matchId}/leaderboard`,
  );

  assert.equal(response.status, 200);

  const body = (await response.json()) as {
    leaderboard: Array<{
      rank: number;
      user: {
        id: string;
        name: string;
      };
      points: number;
      predictions: number;
    }>;
  };

  const leaderboard = body.leaderboard;

  assert.equal(leaderboard.length, 3);

  // Fan B has the highest score.
  assert.deepEqual(
    leaderboard.map((entry) => entry.points),
    [13, 10, 10],
  );

  // Current implementation uses sequential ranks.
  assert.deepEqual(
    leaderboard.map((entry) => entry.rank),
    [1, 2, 3],
  );

  // Tied fans must have deterministic userId ordering.
  const tiedFans = leaderboard.slice(1, 3);

  assert.deepEqual(
    tiedFans.map((entry) => entry.user.id),
    [fanA.id, fanC.id].sort(),
  );

  // Verify Fan B's aggregate.
  const fanBEntry = leaderboard.find(
    (entry) => entry.user?.id === fanB.id,
  );

  assert.ok(fanBEntry);
  assert.equal(fanBEntry.points, 13);
  assert.equal(fanBEntry.predictions, 2);

  // Verify all expected users are present.
  assert.deepEqual(
    leaderboard.map((entry) => entry.user.name).sort(),
    [
      "Leaderboard Test Fan 1",
      "Leaderboard Test Fan 2",
      "Leaderboard Test Fan 3",
    ].sort(),
  );
});
