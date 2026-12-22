
import { prisma } from "./lib/prisma.js";

async function main() {
  console.log("Starting Krikbuzz Live database seed...");

  // Create or update the permanent demo match.
  const match = await prisma.match.upsert({
    where: {
      id: "demo",
    },
    update: {
      homeTeam: "India",
      awayTeam: "Australia",
      venue: "Krikbuzz Demo Stadium",
      status: "LIVE",
    },
    create: {
      id: "demo",
      homeTeam: "India",
      awayTeam: "Australia",
      venue: "Krikbuzz Demo Stadium",
      status: "LIVE",
      lastSeq: 0,
      startedAt: new Date(),
    },
  });

  // First innings: India batting.
  await prisma.innings.upsert({
    where: {
  matchId_cycleNumber_inningsNumber: {
    matchId: "demo",
    cycleNumber: 1,
    inningsNumber: 1,
  },
},
    update: {},
    create: {
      matchId: match.id,
      inningsNumber: 1,
      battingTeam: "India",
      bowlingTeam: "Australia",
      runs: 0,
      wickets: 0,
      legalBalls: 0,
    },
  });

  // Second innings: Australia batting.
  await prisma.innings.upsert({
    where: {
  matchId_cycleNumber_inningsNumber: {
    matchId: "demo",
    cycleNumber: 1,
    inningsNumber: 2,
  },
},
    update: {},
    create: {
      matchId: match.id,
      inningsNumber: 2,
      battingTeam: "Australia",
      bowlingTeam: "India",
      runs: 0,
      wickets: 0,
      legalBalls: 0,
    },
  });

  console.log("Demo match seeded successfully!");
  console.log("Match ID:", match.id);
  console.log("India vs Australia");
  console.log("Both innings are ready.");
}

main()
  .catch((error) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
