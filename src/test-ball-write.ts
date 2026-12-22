
import { prisma } from "./lib/prisma.js";
import { saveBall } from "./lib/server/ball-write.js";

async function main() {
  const innings = await prisma.innings.findUnique({
    where: {
  matchId_cycleNumber_inningsNumber: {
    matchId: "demo",
    cycleNumber: 1,
    inningsNumber: 1,
  },
},
  });

  if (!innings) {
    throw new Error("Demo first innings not found");
  }

  const clientEventId = `test-${Date.now()}`;

  const input = {
    matchId: "demo",
    inningsId: innings.id,
    clientEventId,
    batterRuns: 4,
    extraRuns: 0,
    extraType: "NONE" as const,
    isWicket: false,
  };

  const ball = await saveBall(input);

  console.log("Ball saved:", {
    seq: ball.seq,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
    batterRuns: ball.batterRuns,
  });

  // Submit the same event again to verify idempotency.
  const duplicate = await saveBall(input);

  console.log("Duplicate protection:", {
    originalSeq: ball.seq,
    duplicateSeq: duplicate.seq,
    sameEvent: ball.id === duplicate.id,
  });

  const updatedInnings = await prisma.innings.findUnique({
    where: { id: innings.id },
  });

  console.log("Updated innings:", {
    runs: updatedInnings?.runs,
    wickets: updatedInnings?.wickets,
    legalBalls: updatedInnings?.legalBalls,
  });
}

main()
  .catch((error) => {
    console.error("Ball write test failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
