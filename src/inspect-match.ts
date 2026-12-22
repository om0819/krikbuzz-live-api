
import { prisma } from "./lib/prisma.js";

async function main() {
  const innings = await prisma.innings.findMany({
    where: { matchId: "demo" },
    orderBy: [
      { cycleNumber: "asc" },
      { inningsNumber: "asc" },
    ],
  });

  for (const item of innings) {
    const events = await prisma.ballEvent.aggregate({
      where: { inningsId: item.id },
      _count: { id: true },
      _min: { seq: true },
      _max: { seq: true },
    });

    console.log({
      cycle: item.cycleNumber,
      innings: item.inningsNumber,
      team: item.battingTeam,
      runs: item.runs,
      wickets: item.wickets,
      legalBalls: item.legalBalls,
      eventCount: events._count.id,
      firstSeq: events._min.seq,
      lastSeq: events._max.seq,
    });
  }
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });
