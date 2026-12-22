
import { prisma } from "./lib/prisma.js";

async function main() {
  console.log("=== KRICKBUZZ DEMO REPAIR PREVIEW ===");
  console.log("DRY RUN ONLY — NO DATABASE CHANGES\n");

  const match = await prisma.match.findUnique({
    where: { id: "demo" },
  });

  if (!match) {
    throw new Error("Demo match not found");
  }

  const innings = await prisma.innings.findMany({
    where: { matchId: "demo" },
    orderBy: [
      { cycleNumber: "asc" },
      { inningsNumber: "asc" },
    ],
  });

  const totalBalls = await prisma.ballEvent.count({
    where: { matchId: "demo" },
  });

  console.log("MATCH:", {
    id: match.id,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    lastSeq: match.lastSeq,
    totalBallEvents: totalBalls,
  });

  console.log("\nEXISTING INNINGS:");

  for (const item of innings) {
    const stats = await prisma.ballEvent.aggregate({
      where: { inningsId: item.id },
      _count: { id: true },
      _min: { seq: true },
      _max: { seq: true },
    });

    console.log({
      id: item.id,
      cycleNumber: item.cycleNumber,
      inningsNumber: item.inningsNumber,
      battingTeam: item.battingTeam,
      runs: item.runs,
      wickets: item.wickets,
      legalBalls: item.legalBalls,
      eventCount: stats._count.id,
      firstSeq: stats._min.seq,
      lastSeq: stats._max.seq,
    });
  }

  const nextCycle =
    Math.max(0, ...innings.map((item) => item.cycleNumber)) + 1;

  console.log("\nPROPOSED SAFE RECOVERY:");
  console.log({
    preserveExistingInnings: innings.length,
    preserveExistingBallEvents: totalBalls,
    preserveLastSequence: match.lastSeq,
    createNewCycle: nextCycle,
    firstInnings: match.homeTeam,
    secondInnings: match.awayTeam,
    deleteExistingRecords: false,
    modifyExistingBallEvents: false,
  });

  const existingNextCycle = await prisma.innings.findMany({
    where: {
      matchId: "demo",
      cycleNumber: nextCycle,
    },
  });

  if (existingNextCycle.length > 0) {
    throw new Error("Proposed cycle already exists; refusing recovery");
  }

  console.log("\nPREVIEW COMPLETE — DATABASE UNCHANGED");
}

main()
  .catch((error) => {
    console.error("Preview failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
