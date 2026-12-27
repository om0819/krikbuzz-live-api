import { limit, ready, draining } from "./infra.js";
import { live } from "./live.js";
import { frames } from "./active.js";
import type { ErrorRequestHandler } from "express";

import cors from "cors";
import express from "express";
import helmet from "helmet";
import { z } from "zod";
import { predictionsRouter } from "./routes/predictions.js";
import { env } from "./config/env.js";
import { createAccessToken } from "./auth/jwt.js";
import { hashPassword, verifyPassword } from "./auth/password.js";
import { requireAuth } from "./auth/middleware.js";
import { prisma } from "./lib/prisma.js";
import { chatRouter } from "./routes/chat.js";

const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(8)
    .refine(
      (value) => Buffer.byteLength(value, "utf8") <= 72,
      "Password must not exceed 72 bytes",
    ),
});

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1),
});

export function createApp() {
  const app = express();

  if (process.env.TRUST_PROXY_HOPS)
    app.set(
      "trust proxy",
      z.coerce.number().int().min(1).max(5).parse(process.env.TRUST_PROXY_HOPS),
    );
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: env.NODE_ENV === "production" ? [] : null,
        },
      },
    }),
  );

  app.use(
    cors({
      origin: env.WEB_ORIGIN,
    }),
  );

  app.use(express.json({ limit: "1mb" }));
  app.get("/api/ready", async (_, res) => {
    const ok = await ready().catch(() => false);
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "unavailable" });
  });
  app.use((req, res, next) => {
    if (draining) {
      res.status(503).json({ error: "Shutting down" });
      return;
    }
    next();
  });
  app.use(["/api/auth/login", "/api/auth/signup"], limit("auth", 15));
  app.use("/api/matches", live);
  app.use("/api/matches", predictionsRouter);
  app.use("/api/matches", chatRouter);

  // ==========================================
  // HEALTH CHECK
  // ==========================================

  app.get("/api/health", (_request, response) => {
    response.status(200).json({
      status: "ok",
    });
  });

  // ==========================================
  // AUTHENTICATION: SIGNUP
  // ==========================================

  app.post("/api/auth/signup", async (request, response) => {
    const parsed = signupSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "Invalid signup details",
        details: z.treeifyError(parsed.error),
      });
      return;
    }

    const { name, email, password } = parsed.data;

    try {
      const existingUser = await prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });

      if (existingUser) {
        response.status(409).json({
          error: "An account with this email already exists",
        });
        return;
      }

      const passwordHash = await hashPassword(password);

      const user = await prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: "FAN",
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      });

      const token = await createAccessToken({
        userId: user.id,
        role: user.role,
      });

      response.status(201).json({
        token,
        user,
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        response.status(409).json({
          error: "An account with this email already exists",
        });
        return;
      }

      console.error("Signup failed:", error);

      response.status(500).json({
        error: "Failed to create account",
      });
    }
  });

  // ==========================================
  // AUTHENTICATION: LOGIN
  // ==========================================

  app.post("/api/auth/login", async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "Invalid login details",
      });
      return;
    }

    const { email, password } = parsed.data;

    try {
      const user = await prisma.user.findUnique({
        where: { email },
      });

      if (!user) {
        response.status(401).json({
          error: "Invalid email or password",
        });
        return;
      }

      const passwordMatches = await verifyPassword(password, user.passwordHash);

      if (!passwordMatches) {
        response.status(401).json({
          error: "Invalid email or password",
        });
        return;
      }

      const token = await createAccessToken({
        userId: user.id,
        role: user.role,
      });

      response.status(200).json({
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      });
    } catch (error) {
      console.error("Login failed:", error);

      response.status(500).json({
        error: "Failed to login",
      });
    }
  });

  // ==========================================
  // AUTHENTICATION: CURRENT USER
  // Requires a valid Bearer token
  // ==========================================

  app.get("/api/auth/me", requireAuth, (request, response) => {
    response.status(200).json({
      user: request.authUser,
    });
  });

  // ==========================================
  // MATCHES: LIST ALL MATCHES
  // ==========================================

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
          simulating: true,
          startedAt: true,
          innings: {
            orderBy: [{ cycleNumber: "desc" }, { inningsNumber: "desc" }],
            take: 4,
            select: {
              cycleNumber: true,
              inningsNumber: true,
              battingTeam: true,
              summary: true,
              id: true,
              bowlingTeam: true,
              runs: true,
              wickets: true,
              legalBalls: true,
            },
          },
        },
      });

      response.status(200).json({
        matches: matches.map((m) => {
          const innings = frames(m.innings.reverse());
          return {
            ...m,
            venue: m.venue ?? "Venue unavailable",
            innings,
            summary:
              [...innings].reverse().find((i) => i.summary)?.summary ?? null,
          };
        }),
      });
    } catch (error) {
      console.error("Failed to fetch matches:", error);

      response.status(500).json({
        error: "Failed to fetch matches",
      });
    }
  });

  // ==========================================
  // MATCHES: BALL-BY-BALL REPLAY
  // ==========================================

  app.get("/api/matches/:id/balls", async (request, response) => {
    const matchId = request.params.id;

    const sinceSchema = z.coerce
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER);

    const parsedSince = sinceSchema.safeParse(request.query.since ?? "0");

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
          commentary: true,
          cycleNumber: true,
        },
      });

      response.status(200).json({
        balls,
      });
    } catch (error) {
      console.error("Failed to fetch ball events:", error);

      response.status(500).json({
        error: "Failed to fetch ball events",
      });
    }
  });

  const errors: ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status === 400 || err.status === 413 ? err.status : 500;
    console.error(
      JSON.stringify({ status, method: req.method, code: err.code }),
    );
    res.status(status).json({
      error: status === 500 ? "Internal server error" : "Invalid body",
    });
  };
  app.use(errors);
  app.use(express.static("web/dist"));
  return app;
}
