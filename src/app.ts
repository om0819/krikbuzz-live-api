
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { z } from "zod";
import { prisma } from "./lib/prisma.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
    }),
  );
  app.use(express.json({ limit: "1mb" }));

  // Health check
  app.get("/api/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  // List matches
  app.get("/api/matches", async (_request, response) => {
    try {
      const matches = await prisma.match.findMany({
        orderBy: {
          createdAt: "desc",
        },
        select: {
          id: true,
          homeTeam: true,
          awayTeam: true,
          venue: true,
          status: true,
          lastSeq: true,
          startedAt: true,
          innings: {
            orderBy: {
              inningsNumber: "asc",
            },
            select: {
              inningsNumber: true,
              battingTeam: true,
              bowlingTeam: true,
              runs: true,
              wickets: true,
              legalBalls: true,
            },
          },
        },
      });

      response.status(200).json({ matches });
    } catch (error) {
      console.error("Failed to fetch matches:", error);
      response.status(500).json({
        error: "Failed to fetch matches",
      });
    }
  });

  // Fetch ball events after a sequence number
  app.get("/api/matches/:id/balls", async (request, response) => {
    const matchId = request.params.id;

    const sinceSchema = z.coerce
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER);

    const parsedSince = sinceSchema.safeParse(
      request.query.since ?? "0",
    );

    if (!parsedSince.success) {
      response.status(400).json({
        error: "Invalid since parameter. Expected a non-negative integer.",
      });
      return;
    }

    try {
      const match = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });

      if (!match) {
        response.status(404).json({
          error: "Match not found",
        });
        return;
      }

      const balls = await prisma.ballEvent.findMany({
        where: {
          matchId,
          seq: {
            gt: parsedSince.data,
          },
        },
        orderBy: {
          seq: "asc",
        },
        select: {
          id: true,
          matchId: true,
          inningsId: true,
          seq: true,
          overNumber: true,
          ballNumber: true,
          batterId: true,
          bowlerId: true,
          batterRuns: true,
          extraRuns: true,
          extraType: true,
          isWicket: true,
          wicketType: true,
          dismissedBatterId: true,
          isLegal: true,
          occurredAt: true,
        },
      });

      response.status(200).json({ balls });
    } catch (error) {
      console.error("Failed to fetch ball events:", error);
      response.status(500).json({
        error: "Failed to fetch ball events",
      });
    }
  });

  return app;
}
