import { redis } from "../infra.js";

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { createApp } from "../app.js";
import { createAccessToken } from "../auth/jwt.js";
import { prisma } from "../lib/prisma.js";

const isTestEnvironment = process.env.NODE_ENV === "test";

if (!isTestEnvironment) {
  throw new Error(
    "Integration tests require NODE_ENV=test. Refusing to run.",
  );
}

const matchId = `prediction-test-${randomUUID()}`;
const emailOne = `fan-one-${randomUUID()}@example.test`;
const emailTwo = `fan-two-${randomUUID()}@example.test`;

let userOneId: string | undefined;
let userTwoId: string | undefined;
let inningsId: string | undefined;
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

  if (userOneId) {
    await prisma.user.deleteMany({
      where: { id: userOneId },
    });
  }

  if (userTwoId) {
    await prisma.user.deleteMany({
      where: { id: userTwoId },
    });
  }

  await prisma.$disconnect();
  redis?.disconnect();
});

test("prediction is locked after a wide starts the over", async () => {
  // Create two isolated fan accounts.
  const [userOne, userTwo] = await Promise.all([
    prisma.user.create({
      data: {
        name: "Integration Fan One",
        email: emailOne,
        passwordHash: "integration-test-only",
        role: "FAN",
      },
    }),
    prisma.user.create({
      data: {
        name: "Integration Fan Two",
        email: emailTwo,
        passwordHash: "integration-test-only",
        role: "FAN",
      },
    }),
  ]);

  userOneId = userOne.id;
  userTwoId = userTwo.id;

  // Create an isolated live match.
  await prisma.match.create({
    data: {
      id: matchId,
      homeTeam: "Test Home",
      awayTeam: "Test Away",
      status: "LIVE",
      lastSeq: 0,
    },
  });

  const innings = await prisma.innings.create({
    data: {
      matchId,
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeam: "Test Home",
      bowlingTeam: "Test Away",
    },
  });

  inningsId = innings.id;

  // Start an ephemeral HTTP server without starting the simulator.
  const app = createApp();
  server = app.listen(0);

  await new Promise<void>((resolve, reject) => {
    server!.once("listening", resolve);
    server!.once("error", reject);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine integration test server port");
  }

  const baseUrl = `http://127.0.0.1:${address.port}`;

  const tokenOne = await createAccessToken({
    userId: userOne.id,
    role: userOne.role,
  });

  const tokenTwo = await createAccessToken({
    userId: userTwo.id,
    role: userTwo.role,
  });

  // First fan predicts before the over begins.
  const firstPrediction = await fetch(
    `${baseUrl}/api/matches/${matchId}/predictions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenOne}`,
      },
      body: JSON.stringify({
        innings: 1,
        over: 1,
        bucket: "0-5",
      }),
    },
  );

  assert.equal(
    firstPrediction.status,
    201,
    "Prediction should be accepted before the over starts",
  );

  // Record a wide as the first delivery of over 1.
  await prisma.ballEvent.create({
    data: {
      matchId,
      inningsId,
      cycleNumber: 1,
      seq: 1,
      clientEventId: `wide-${randomUUID()}`,
      overNumber: 1,
      ballNumber: 1,
      batterRuns: 0,
      extraRuns: 1,
      extraType: "WIDE",
      isWicket: false,
      isLegal: false,
    },
  });

  await prisma.match.update({
    where: { id: matchId },
    data: { lastSeq: 1 },
  });

  // Second fan tries to predict after the wide.
  const secondPrediction = await fetch(
    `${baseUrl}/api/matches/${matchId}/predictions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenTwo}`,
      },
      body: JSON.stringify({
        innings: 1,
        over: 1,
        bucket: "6-10",
      }),
    },
  );

  assert.equal(
    secondPrediction.status,
    409,
    "Prediction must be rejected after the first delivery, including a wide",
  );

  const responseBody = await secondPrediction.json() as {
    error?: string;
  };

  assert.match(
    responseBody.error ?? "",
    /over has already started/i,
  );

  // Confirm the first prediction remains intact.
  const savedPrediction = await prisma.prediction.findUnique({
    where: {
      userId_inningsId_overNumber: {
        userId: userOne.id,
        inningsId,
        overNumber: 1,
      },
    },
  });

  assert.ok(savedPrediction);
  assert.equal(savedPrediction.points, 0);
  assert.equal(savedPrediction.actualBucket, null);

  // Confirm the rejected fan has no prediction.
  const rejectedPrediction = await prisma.prediction.findUnique({
    where: {
      userId_inningsId_overNumber: {
        userId: userTwo.id,
        inningsId,
        overNumber: 1,
      },
    },
  });

  assert.equal(rejectedPrediction, null);
});
