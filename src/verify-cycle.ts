
import { prisma } from "./lib/prisma.js";

async function main() {
  const innings = await prisma.innings.findMany({
    where: {
      matchId: "demo",
      cycleNumber: 2,
    },
    orderBy: {
      inningsNumber: "asc",
    },
  });

  console.log("CYCLE 2 VERIFICATION");

  for (const item of innings) {
    const count = await prisma.ballEvent.count({
      where: { inningsId: item.id },
    });

    console.log({
      id: item.id,
      cycleNumber: item.cycleNumber,
      inningsNumber: item.inningsNumber,
      battingTeam: item.battingTeam,
      bowlingTeam: item.bowlingTeam,
      runs: item.runs,
      wickets: item.wickets,
      legalBalls: item.legalBalls,
      eventCount: count,
    });
  }

  const match = await prisma.match.findUnique({
    where: { id: "demo" },
    select: { lastSeq: true },
  });

  console.log("GLOBAL LAST SEQUENCE:", match?.lastSeq);
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });
