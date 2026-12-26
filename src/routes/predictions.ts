
import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../auth/middleware.js";
import { prisma } from "../lib/prisma.js";

export const predictionsRouter = Router();

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

const bucketToDatabase = {
  "0-5": "ZERO_TO_FIVE",
  "6-10": "SIX_TO_TEN",
  "11+": "ELEVEN_PLUS",
} as const;

// POST /api/matches/:id/predictions
predictionsRouter.post(
  "/:id/predictions",
  requireAuth,
  async (request, response) => {
    const parsed = predictionSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "Invalid prediction",
        details: z.treeifyError(parsed.error),
      });
      return;
    }

    const matchIdParam = request.params.id;
    const matchId = Array.isArray(matchIdParam)
      ? matchIdParam[0]
      : matchIdParam;

    if (!matchId) {
      response.status(400).json({
        error: "Invalid match id",
      });
      return;
    }

    const user = request.authUser!;

    // Only FAN accounts can submit predictions.
    if (user.role !== "FAN") {
      response.status(403).json({
        error: "Only fans can submit predictions",
      });
      return;
    }

    const { innings, over, bucket } = parsed.data;
    const userId = user.id;

    try {
      const result = await prisma.$transaction(
        async (tx) => {
          // Serialize prediction submissions against ball writes.
          const matches = await tx.$queryRaw<
            { id: string; status: string }[]
          >`
            SELECT id, status
            FROM "Match"
            WHERE id = ${matchId}
            FOR UPDATE
          `;

          if (matches.length === 0) {
            return {
              error: "MATCH_NOT_FOUND" as const,
            };
          }

          const match = matches[0];

          if (!match) {
            return {
              error: "MATCH_NOT_FOUND" as const,
            };
          }

          // Predictions are accepted only during live matches.
          if (match.status !== "LIVE") {
            return {
              error: "MATCH_NOT_LIVE" as const,
            };
          }

          const activeInnings = await tx.innings.findFirst({
            where: {
              matchId,
            },
            orderBy: [
              { cycleNumber: "desc" },
              { inningsNumber: "desc" },
            ],
          });

          if (!activeInnings) {
            return {
              error: "INNINGS_NOT_FOUND" as const,
            };
          }

          if (
            activeInnings.inningsNumber !== innings ||
            activeInnings.wickets >= 10 ||
            activeInnings.legalBalls >= 120
          ) {
            return {
              error: "INNINGS_NOT_ACTIVE" as const,
            };
          }

          // One-based over numbering.
          // At 0 legal balls, over 1 is upcoming.
          // At 1-6 legal balls, over 2 is upcoming.
          const nextUpcomingOver =
            Math.ceil(activeInnings.legalBalls / 6) + 1;

          if (over !== nextUpcomingOver) {
            return {
              error: "OVER_NOT_UPCOMING" as const,
            };
          }

          // A wide or no-ball starts an over without
          // increasing legalBalls. Therefore, inspect actual
          // ball events to ensure the over has not started.
          const existingBall = await tx.ballEvent.findFirst({
            where: {
              inningsId: activeInnings.id,
              overNumber: over,
            },
            select: {
              id: true,
            },
          });

          if (existingBall) {
            return {
              error: "OVER_ALREADY_STARTED" as const,
            };
          }

          const prediction = await tx.prediction.create({
            data: {
              userId,
              inningsId: activeInnings.id,
              overNumber: over,
              predictedBucket: bucketToDatabase[bucket],
            },
            select: {
              id: true,
              inningsId: true,
              overNumber: true,
              predictedBucket: true,
              points: true,
              createdAt: true,
            },
          });

          return {
            prediction,
          };
        },
        {
          isolationLevel: "ReadCommitted",
          timeout: 10000,
        },
      );

      if ("error" in result) {
        const errors = {
          MATCH_NOT_FOUND: [
            404,
            "Match not found",
          ],
          MATCH_NOT_LIVE: [
            409,
            "Predictions are only available during live matches",
          ],
          INNINGS_NOT_FOUND: [
            409,
            "No active innings",
          ],
          INNINGS_NOT_ACTIVE: [
            409,
            "This innings is not active",
          ],
          OVER_NOT_UPCOMING: [
            409,
            "Predictions are only accepted for the next upcoming over",
          ],
          OVER_ALREADY_STARTED: [
            409,
            "Predictions are locked because this over has already started",
          ],
        } as const;

        const [status, message] = errors[result.error];

        response.status(status).json({
          error: message,
        });
        return;
      }

      response.status(201).json({
        prediction: result.prediction,
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        response.status(409).json({
          error: "You have already predicted this over",
        });
        return;
      }

      console.error("Prediction submission failed:", error);

      response.status(500).json({
        error: "Failed to submit prediction",
      });
    }
  },
);

// GET /api/matches/:id/leaderboard
predictionsRouter.get(
  "/:id/leaderboard",
  async (request, response) => {
    const matchIdParam = request.params.id;
    const matchId = Array.isArray(matchIdParam)
      ? matchIdParam[0]
      : matchIdParam;

    if (!matchId) {
      response.status(400).json({
        error: "Invalid match id",
      });
      return;
    }

    try {
      const match = await prisma.match.findUnique({
        where: {
          id: matchId,
        },
        select: {
          id: true,
        },
      });

      if (!match) {
        response.status(404).json({
          error: "Match not found",
        });
        return;
      }

      const totals = await prisma.prediction.groupBy({
        by: ["userId"],
        where: {
          innings: {
            matchId,
          },
        },
        _sum: {
          points: true,
        },
        _count: {
          _all: true,
        },
        orderBy: [
          {
            _sum: {
              points: "desc",
            },
          },
          {
            userId: "asc",
          },
        ],
      });

      const users = await prisma.user.findMany({
        where: {
          id: {
            in: totals.map((item) => item.userId),
          },
        },
        select: {
          id: true,
          name: true,
        },
      });

      const userById = new Map(
        users.map((user) => [user.id, user]),
      );

      const leaderboard = totals.map((item, index) => ({
        rank: index + 1,
        user: userById.get(item.userId) ?? null,
        points: item._sum.points ?? 0,
        predictions: item._count._all,
      }));

      response.status(200).json({
        leaderboard,
      });
    } catch (error) {
      console.error("Leaderboard fetch failed:", error);

      response.status(500).json({
        error: "Failed to fetch leaderboard",
      });
    }
  },
);
