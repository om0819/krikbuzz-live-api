
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../prisma.js";
import { saveBall } from "./ball-write.js";

if (process.env.NODE_ENV !== "test") {
  throw new Error(
    "Integration tests require NODE_ENV=test. Refusing to run.",
  );
}

const suffix = randomUUID();
const matchId = `settlement-test-${suffix}`;

const userEmails = [
  `exact-${suffix}@example.test`,
  `adjacent-${suffix}@example.test`,
  `distant-${suffix}@example.test`,
];

let inningsId: string | undefined;
const userIds: string[] = [];

after(async () => {
  if (inningsId) {
    await prisma.prediction.deleteMany({
      where: { inningsId },
    });

    await prisma.ballEvent.deleteMany({
      where: { inningsId },
    });

    await prisma.innings.deleteMany({
      where: { id: inningsId, matchId },
    });
  }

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

test("completed over settles predictions and awards correct points", async () => {
  // Create three independent fans.
  const users = await Promise.all(
    userEmails.map((email, index) =>
      prisma.user.create({
        data: {
          name: `Settlement Test Fan ${index + 1}`,
          email,
          passwordHash: "integration-test-only",
          role: "FAN",
        },
      }),
    ),
  );

  // Explicitly verify that all three users exist.
  assert.equal(users.length, 3);

  const [fanA, fanB, fanC] = users;

  assert.ok(fanA);
  assert.ok(fanB);
  assert.ok(fanC);

  userIds.push(...users.map((user) => user.id));

  // Create a dedicated live match.
  await prisma.match.create({
    data: {
      id: matchId,
      homeTeam: "Settlement Home",
      awayTeam: "Settlement Away",
      status: "LIVE",
      lastSeq: 0,
    },
  });

  const innings = await prisma.innings.create({
    data: {
      matchId,
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeam: "Settlement Home",
      bowlingTeam: "Settlement Away",
    },
  });

  inningsId = innings.id;

  // All three fans predict before the over begins.
  await prisma.prediction.createMany({
    data: [
      {
        userId: fanA.id,
        inningsId,
        overNumber: 1,
        predictedBucket: "ZERO_TO_FIVE",
      },
      {
        userId: fanB.id,
        inningsId,
        overNumber: 1,
        predictedBucket: "SIX_TO_TEN",
      },
      {
        userId: fanC.id,
        inningsId,
        overNumber: 1,
        predictedBucket: "ELEVEN_PLUS",
      },
    ],
  });

  // First five legal balls score zero.
  for (let ball = 1; ball <= 5; ball++) {
    const result = await saveBall({
      matchId,
      inningsId,
      clientEventId: `settlement-${suffix}-${ball}`,
      batterRuns: 0,
      extraRuns: 0,
      extraType: "NONE",
      isWicket: false,
    });

    assert.equal(result.created, true);
    assert.equal(result.seq, ball);
  }

  // Sixth legal ball scores three.
  const finalBallInput = {
    matchId,
    inningsId,
    clientEventId: `settlement-${suffix}-6`,
    batterRuns: 3,
    extraRuns: 0,
    extraType: "NONE" as const,
    isWicket: false,
  };

  const finalBall = await saveBall(finalBallInput);

  assert.equal(finalBall.created, true);
  assert.equal(finalBall.seq, 6);
  assert.equal(finalBall.overNumber, 1);
  assert.equal(finalBall.ballNumber, 6);

  // Verify all predictions were settled.
  const predictions = await prisma.prediction.findMany({
    where: {
      inningsId,
      overNumber: 1,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  assert.equal(predictions.length, 3);

  const pointsByUser = new Map(
    predictions.map((prediction) => [
      prediction.userId,
      prediction.points,
    ]),
  );

  assert.equal(pointsByUser.get(fanA.id), 10);
  assert.equal(pointsByUser.get(fanB.id), 3);
  assert.equal(pointsByUser.get(fanC.id), 0);

  for (const prediction of predictions) {
    assert.equal(
      prediction.actualBucket,
      "ZERO_TO_FIVE",
    );

    assert.ok(
      prediction.settledAt instanceof Date,
      "Prediction should have a settlement timestamp",
    );
  }

  // Verify the match score and innings state.
  const updatedInnings = await prisma.innings.findUniqueOrThrow({
    where: { id: inningsId },
  });

  assert.equal(updatedInnings.runs, 3);
  assert.equal(updatedInnings.wickets, 0);
  assert.equal(updatedInnings.legalBalls, 6);

  // Verify leaderboard totals from persisted prediction points.
  const leaderboard = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { inningsId },
    _sum: { points: true },
  });

  const leaderboardPoints = new Map(
    leaderboard.map((entry) => [
      entry.userId,
      entry._sum.points ?? 0,
    ]),
  );

  assert.equal(leaderboardPoints.get(fanA.id), 10);
  assert.equal(leaderboardPoints.get(fanB.id), 3);
  assert.equal(leaderboardPoints.get(fanC.id), 0);

  // Replay the same delivery. It must be idempotent.
  const replay = await saveBall(finalBallInput);

  assert.equal(replay.created, false);
  assert.equal(replay.seq, 6);

  const ballCount = await prisma.ballEvent.count({
    where: { matchId },
  });

  assert.equal(ballCount, 6);

  const predictionsAfterReplay =
    await prisma.prediction.findMany({
      where: { inningsId, overNumber: 1 },
    });

  assert.equal(
    predictionsAfterReplay.reduce(
      (total, prediction) => total + prediction.points,
      0,
    ),
    13,
  );
});
