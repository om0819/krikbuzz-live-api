
import { prisma } from "./lib/prisma.js";

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    const matches = await tx.$queryRaw<
      Array<{ id: string; lastSeq: number }>
    >`
      SELECT id, "lastSeq"
      FROM "Match"
      WHERE id = 'demo'
      FOR UPDATE
    `;

    if (!matches[0]) {
      throw new Error("Demo match not found");
    }

    const match = await tx.match.findUnique({
      where: { id: "demo" },
    });

    if (!match) {
      throw new Error("Demo match not found");
    }

    const latest = await tx.innings.findFirst({
      where: { matchId: "demo" },
      orderBy: [
        { cycleNumber: "desc" },
        { inningsNumber: "desc" },
      ],
    });

    const nextCycle = (latest?.cycleNumber ?? 0) + 1;

    const existing = await tx.innings.findUnique({
      where: {
        matchId_cycleNumber_inningsNumber: {
          matchId: "demo",
          cycleNumber: nextCycle,
          inningsNumber: 1,
        },
      },
    });

    if (existing) {
      throw new Error(
        `Cycle ${nextCycle} innings 1 already exists. Aborting.`,
      );
    }

    const innings = await tx.innings.create({
      data: {
        matchId: "demo",
        cycleNumber: nextCycle,
        inningsNumber: 1,
        battingTeam: match.homeTeam,
        bowlingTeam: match.awayTeam,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
      },
    });

    return {
      cycleNumber: nextCycle,
      inningsId: innings.id,
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      preservedLastSeq: matches[0].lastSeq,
    };
  });

  console.log("NEW CLEAN CYCLE CREATED:");
  console.log(result);
  console.log("Existing ball events were not modified.");
}

main()
  .catch((error) => {
    console.error("Cycle creation failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
