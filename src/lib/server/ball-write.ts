import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../prisma.js";
import { calculateDelivery, type DeliveryInput } from "../cricket/scoring.js";

type WicketType =
  | "BOWLED"
  | "CAUGHT"
  | "LBW"
  | "RUN_OUT"
  | "STUMPED"
  | "HIT_WICKET"
  | "RETIRED_HURT"
  | "RETIRED_OUT"
  | "OBSTRUCTING_FIELD"
  | "OTHER";

type PredictionBucket = "ZERO_TO_FIVE" | "SIX_TO_TEN" | "ELEVEN_PLUS";

export interface SaveBallInput extends DeliveryInput {
  simulated?: boolean;
  matchId: string;
  inningsId: string;
  clientEventId: string;
  batterId?: string;
  bowlerId?: string;
  wicketType?: WicketType;
  dismissedBatterId?: string;
}

export function getPredictionBucket(runs: number): PredictionBucket {
  if (runs <= 5) return "ZERO_TO_FIVE";
  if (runs <= 10) return "SIX_TO_TEN";
  return "ELEVEN_PLUS";
}

export function getPredictionPoints(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const bucketOrder: PredictionBucket[] = [
    "ZERO_TO_FIVE",
    "SIX_TO_TEN",
    "ELEVEN_PLUS",
  ];

  const difference = Math.abs(
    bucketOrder.indexOf(predicted) - bucketOrder.indexOf(actual),
  );

  if (difference === 0) return 10;
  if (difference === 1) return 3;
  return 0;
}

/**
 * Settles predictions for one completed over.
 *
 * Runs include batter runs and all extras.
 * Only unsettled predictions are updated.
 *
 * Must be called inside the saveBall transaction while
 * the corresponding Match row is locked.
 */
async function settleOver(
  tx: Prisma.TransactionClient,
  inningsId: string,
  overNumber: number,
): Promise<void> {
  const overTotals = await tx.ballEvent.aggregate({
    where: {
      inningsId,
      overNumber,
    },
    _sum: {
      batterRuns: true,
      extraRuns: true,
    },
  });

  const totalRuns =
    (overTotals._sum.batterRuns ?? 0) +
    (overTotals._sum.extraRuns ?? 0);

  const actualBucket = getPredictionBucket(totalRuns);

  const settledAt = new Date();

  for (const predictedBucket of [
    "ZERO_TO_FIVE",
    "SIX_TO_TEN",
    "ELEVEN_PLUS",
  ] as const) {
    await tx.prediction.updateMany({
      where: {
        inningsId,
        overNumber,
        settledAt: null,
        predictedBucket,
      },
      data: {
        actualBucket,
        settledAt,
        points: getPredictionPoints(predictedBucket, actualBucket),
      },
    });
  }
}

export async function saveBall(input: SaveBallInput) {
  if (!input.clientEventId.trim()) {
    throw new Error("clientEventId is required");
  }

  return prisma.$transaction(
    async (tx) => {
      // Serialize all ball writes and prediction submissions.
      const lockedMatches = await tx.$queryRaw<
        Array<{
          id: string;
          homeTeam: string;
          awayTeam: string;
          lastSeq: number;
          status: string;
          due: boolean;
          now: Date;
        }>
      >`
        SELECT
          id,
          "homeTeam",
          "awayTeam",
          "lastSeq",
          status,
          clock_timestamp() AT TIME ZONE 'UTC' AS now,
          (
            simulating AND (
              "nextTick" IS NULL OR
              "nextTick" <= clock_timestamp() AT TIME ZONE 'UTC'
            )
          ) AS due
        FROM "Match"
        WHERE id = ${input.matchId}
        FOR UPDATE
      `;

      const match = lockedMatches[0];

      if (!match) {
        throw new Error("Match not found");
      }

      // Idempotency: never persist or settle the same event twice.
      const existing = await tx.ballEvent.findUnique({
        where: {
          matchId_clientEventId: {
            matchId: input.matchId,
            clientEventId: input.clientEventId,
          },
        },
      });

      if (existing) {
        return {
          ...existing,
          created: false,
        };
      }

      if (match.status !== "LIVE" || (input.simulated && !match.due)) {
        throw new Error("Inactive tick");
      }

      const innings = await tx.innings.findFirst({
        where: {
          id: input.inningsId,
          matchId: input.matchId,
        },
      });

      if (!innings) {
        throw new Error("Innings not found for this match");
      }

      if (innings.wickets >= 10 || innings.legalBalls >= 120) {
        throw new Error("Innings is already complete");
      }

      const first =
        innings.inningsNumber === 2
          ? await tx.innings.findFirst({
              where: {
                matchId: input.matchId,
                cycleNumber: innings.cycleNumber,
                inningsNumber: 1,
              },
            })
          : null;

      if (first && input.matchId === "demo" && innings.runs > first.runs) throw new Error("Already chased");
      if (first && first.wickets < 10 && first.legalBalls < 120) {
        throw new Error("First innings unfinished");
      }

      const result = calculateDelivery(
        {
          runs: innings.runs,
          wickets: innings.wickets,
          legalBalls: innings.legalBalls,
        },
        input,
      );

      const seq = match.lastSeq + 1;

      const ball = await tx.ballEvent.create({
        data: {
          matchId: input.matchId,
          inningsId: input.inningsId,
          seq,
          clientEventId: input.clientEventId,
          overNumber: result.overNumber,
          ballNumber: result.ballNumber,
          batterRuns: input.batterRuns,
          extraRuns: input.extraRuns,
          extraType: input.extraType,
          isWicket: input.isWicket,
          wicketType: input.wicketType ?? null,
          dismissedBatterId: input.dismissedBatterId ?? null,
          isLegal: result.isLegal,
          batterId: input.batterId ?? null,
          bowlerId: input.bowlerId ?? null,
          cycleNumber: innings.cycleNumber,
        },
      });

      let striker = input.batterId ?? innings.strikerId;
      let other = innings.nonStrikerId ?? innings.battingTeam + " batter 2";

      if (input.simulated) {
        if (input.isWicket) {
          striker =
            innings.wickets === 9
              ? null
              : innings.battingTeam + " batter " + (innings.wickets + 3);
        }

        const running =
          input.batterRuns + input.extraRuns - (result.isLegal ? 0 : 1);

        if (
          (running % 2 === 1) !==
          (result.isLegal && result.updatedScore.legalBalls % 6 === 0)
        ) {
          if (striker) {
            [striker, other] = [other, striker];
          }
        }
      }

      await tx.innings.update({
        where: {
          id: input.inningsId,
        },
        data: {
          runs: result.updatedScore.runs,
          ...(input.simulated
            ? { strikerId: striker, nonStrikerId: other }
            : {}),
          wickets: result.updatedScore.wickets,
          legalBalls: result.updatedScore.legalBalls,
        },
      });

      await tx.match.update({
        where: {
          id: input.matchId,
        },
        data: {
          lastSeq: seq,
          ...(input.simulated
            ? { nextTick: new Date(match.now.getTime() + 1800) }
            : {}),
        },
      });

      const inningsComplete =
        result.updatedScore.wickets >= 10 ||
        result.updatedScore.legalBalls >= 120 ||
        (!!first && result.updatedScore.runs > first.runs);

      const overComplete =
        result.isLegal && result.updatedScore.legalBalls % 6 === 0;

      // Settle completed overs, including a final partial over.
      if (overComplete || inningsComplete) {
        await settleOver(tx, input.inningsId, result.overNumber);
      }

      if (inningsComplete) {
        if (innings.inningsNumber === 2) {
          if (input.matchId === "demo") {
            // Start the next demo cycle without deleting history.
            const latest = await tx.innings.aggregate({
              where: { matchId: input.matchId },
              _max: { cycleNumber: true },
            });

            const nextCycle = (latest._max.cycleNumber ?? innings.cycleNumber) + 1;

            await tx.innings.create({
              data: {
                matchId: input.matchId,
                cycleNumber: nextCycle,
                inningsNumber: 1,
                battingTeam: match.homeTeam,
                bowlingTeam: match.awayTeam,
                runs: 0,
                wickets: 0,
                legalBalls: 0,
              },
            });

            await tx.match.update({
              where: { id: input.matchId },
              data: {
                status: "LIVE",
                simulating: true,
                nextTick: new Date(match.now.getTime() + 1800),
              },
            });
          } else {
            // Preserve normal match completion behavior.
            await tx.match.update({
              where: { id: input.matchId },
              data: { status: "COMPLETED", simulating: false },
            });
          }
        } else {
          // Create the second innings of the current cycle.
          const data = {
            matchId: input.matchId,
            cycleNumber: innings.cycleNumber,
            inningsNumber: 2,
          };

          await tx.innings.upsert({
            where: {
              matchId_cycleNumber_inningsNumber: data,
            },
            create: {
              ...data,
              battingTeam: innings.bowlingTeam,
              bowlingTeam: innings.battingTeam,
            },
            update: {},
          });
        }
      }

      return {
        ...ball,
        inningsComplete,
        created: true,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5000,
      timeout: 20000,
    },
  );
}
