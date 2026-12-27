import { prisma } from "./lib/prisma.js";
// Lock the same row used by saveBall. Recover old demo state without
// resetting sequences, settled predictions or prior cycle records.
export async function startDemo() {
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`INSERT INTO "Match" (id,"homeTeam","awayTeam",venue,status,"startedAt","updatedAt") VALUES ('demo','India','Australia','Wankhede Stadium, Mumbai','LIVE',now(),now()) ON CONFLICT (id) DO NOTHING`;
      await tx.$queryRaw`SELECT id FROM "Match" WHERE id='demo' FOR UPDATE`;
      const m = await tx.match.findUniqueOrThrow({
        where: { id: "demo" },
        include: {
          innings: {
            orderBy: [{ cycleNumber: "desc" }, { inningsNumber: "desc" }],
            take: 2,
          },
        },
      });
      const [last, prior] = m.innings;
      const finished = (x: typeof last) =>
        !!x && (x.wickets >= 10 || x.legalBalls >= 120);
      let cycle = last?.cycleNumber ?? 1;
      let next = 0;
      if (!last) next = 1;
      else if (
        m.status === "COMPLETED" ||
        (last.inningsNumber === 2 &&
          (finished(last) ||
            !prior ||
            prior.cycleNumber !== cycle ||
            last.runs > prior.runs ||
            (!!(last.legalBalls || last.wickets || last.runs) &&
              !finished(prior))))
      ) {
        cycle++;
        next = 1;
      } else if (last.inningsNumber === 1 && finished(last)) next = 2;
      if (next)
        await tx.innings.create({
          data: {
            matchId: m.id,
            cycleNumber: cycle,
            inningsNumber: next,
            battingTeam: next === 1 ? m.homeTeam : m.awayTeam,
            bowlingTeam: next === 1 ? m.awayTeam : m.homeTeam,
          },
        });
      await tx.match.update({
        where: { id: m.id },
        data: {
          simulating: true,
          status: "LIVE",
          startedAt: m.startedAt ?? new Date(),
        },
      });
    },
    { timeout: 15000 },
  );
}
