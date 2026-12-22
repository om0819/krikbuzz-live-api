
import { prisma } from "./lib/prisma.js";

async function main() {
  const events = await prisma.ballEvent.findMany({
    where: {
      matchId: "demo",
      seq: { gte: 141, lte: 283 },
    },
    orderBy: { seq: "asc" },
  });

  const summary = events.reduce(
    (acc, ball) => ({
      runs: acc.runs + ball.batterRuns + ball.extraRuns,
      wickets: acc.wickets + Number(ball.isWicket),
      legalBalls: acc.legalBalls + Number(ball.isLegal),
    }),
    { runs: 0, wickets: 0, legalBalls: 0 },
  );

  console.log("PROPOSED CYCLE 2 INNINGS 1");
  console.log({
    eventCount: events.length,
    firstSeq: events[0]?.seq,
    lastSeq: events.at(-1)?.seq,
    ...summary,
  });

  console.log(
    "Expected: 143 events, seq 141-283, 353 runs, 6 wickets, 133 legal balls",
  );
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });
