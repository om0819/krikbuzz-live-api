
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../prisma.js";
import {
  calculateDelivery,
  type DeliveryInput,
} from "../cricket/scoring.js";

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

type PredictionBucket =
  | "ZERO_TO_FIVE"
  | "SIX_TO_TEN"
  | "ELEVEN_PLUS";

export interface SaveBallInput extends DeliveryInput {
  matchId: string;
  inningsId: string;
  clientEventId: string;
  batterId?: string;
  bowlerId?: string;
  wicketType?: WicketType;
  dismissedBatterId?: string;
}

export function getPredictionBucket(runs: number): PredictionBucket {  if (runs <= 5) return "ZERO_TO_FIVE";
  if (runs <= 10) return "SIX_TO_TEN";
  return "ELEVEN_PLUS";
}

export function getPredictionPoints(  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const bucketOrder: PredictionBucket[] = [
    "ZERO_TO_FIVE",
    "SIX_TO_TEN",
    "ELEVEN_PLUS",
  ];

  const difference = Math.abs(
    bucketOrder.indexOf(predicted) -
      bucketOrder.indexOf(actual),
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

  const predictions = await tx.prediction.findMany({
    where: {
      inningsId,
      overNumber,
      settledAt: null,
    },
    select: {
      id: true,
      predictedBucket: true,
    },
  });

  const settledAt = new Date();

  for (const prediction of predictions) {
    await tx.prediction.updateMany({
      where: {
        id: prediction.id,
        settledAt: null,
      },
      data: {
        actualBucket,
        points: getPredictionPoints(
          prediction.predictedBucket,
          actualBucket,
        ),
        settledAt,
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
      // Serialize all ball writes and prediction submissions
      // for this match.
      const lockedMatches = await tx.$queryRaw<
        Array<{ id: string; lastSeq: number }>
      >`
        SELECT id, "lastSeq"
        FROM "Match"
        WHERE id = ${input.matchId}
        FOR UPDATE
      `;

      const match = lockedMatches[0];

      if (!match) {
        throw new Error("Match not found");
      }

      // Idempotency: never persist or settle the same
      // client event twice.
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

      const innings = await tx.innings.findFirst({
        where: {
          id: input.inningsId,
          matchId: input.matchId,
        },
      });

      if (!innings) {
        throw new Error("Innings not found for this match");
      }

      if (
        innings.wickets >= 10 ||
        innings.legalBalls >= 120
      ) {
        throw new Error("Innings is already complete");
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

      await tx.innings.update({
        where: {
          id: input.inningsId,
        },
        data: {
          runs: result.updatedScore.runs,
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
        },
      });

      const inningsComplete =
        result.updatedScore.wickets >= 10 ||
        result.updatedScore.legalBalls >= 120;

      const overComplete =
        result.isLegal &&
        result.updatedScore.legalBalls % 6 === 0;

      // Settle completed overs, including a final partial
      // over when the innings ends early.
      if (overComplete || inningsComplete) {
        await settleOver(
          tx,
          input.inningsId,
          result.overNumber,
        );
      }

      return {
        ...ball,
        created: true,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 10_000,
    },
  );
}
