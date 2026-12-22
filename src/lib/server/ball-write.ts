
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

export interface SaveBallInput extends DeliveryInput {
  matchId: string;
  inningsId: string;
  clientEventId: string;
  batterId?: string;
  bowlerId?: string;
  wicketType?: WicketType;
  dismissedBatterId?: string;
}

export async function saveBall(input: SaveBallInput) {
  if (!input.clientEventId.trim()) {
    throw new Error("clientEventId is required");
  }

  return prisma.$transaction(
    async (tx) => {
      // Serialize all ball writes for this match.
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

      // Idempotency: never persist the same client event twice.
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
