import { limit } from "../infra.js";

import { Router } from "express";
import { z } from "zod";

import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../auth/middleware.js";
import { moderateChatMessage } from "../lib/ai/moderation.js";
import { chatBus } from "../lib/realtime/chat-bus.js";

export const chatRouter = Router();

const matchIdSchema = z.string().trim().min(1);

const messageSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

const historySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  beforeId: z.string().min(1).max(128).optional(),
  before: z.string().datetime().optional(),
});

function getMatchId(value: string | string[] | undefined): string | null {
  const parsed = matchIdSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

// ==========================================
// GET CHAT HISTORY
// GET /api/matches/:id/chat
// ==========================================

chatRouter.get("/:id/chat", async (request, response) => {
  const matchId = getMatchId(request.params.id);

  if (!matchId) {
    response.status(400).json({
      error: "Invalid match ID",
    });
    return;
  }

  const parsed = historySchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      error: "Invalid pagination parameters",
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

    const messages = await prisma.chatMessage.findMany({
      where: {
        matchId,
        ...(parsed.data.before
          ? {
              OR: [
                { createdAt: { lt: new Date(parsed.data.before) } },
                ...(parsed.data.beforeId
                  ? [
                      {
                        createdAt: new Date(parsed.data.before),
                        id: { lt: parsed.data.beforeId },
                      },
                    ]
                  : []),
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: parsed.data.limit,
      select: {
        id: true,
        text: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    response.status(200).json({
      messages: messages.reverse(),
    });
  } catch (error) {
    console.error("Chat history failed:", error);

    response.status(500).json({
      error: "Failed to fetch chat history",
    });
  }
});

// ==========================================
// SEND CHAT MESSAGE
// POST /api/matches/:id/chat
// ==========================================

chatRouter.post(
  "/:id/chat",
  requireAuth,
  (request,response,next)=>{
    const parsed = messageSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "Invalid message",
        details: z.treeifyError(parsed.error),
      });
      return;
    }

    response.locals.message=parsed.data.text;
    next();
  },
  limit("chat", 5, 10000),
  async (request, response) => {
    const matchId = getMatchId(request.params.id);

    if (!matchId) {
      response.status(400).json({
        error: "Invalid match ID",
      });
      return;
    }

    const user = request.authUser;

    if (!user) {
      response.status(401).json({
        error: "Authentication required",
      });
      return;
    }

    if (user.role !== "FAN") {
      response.status(403).json({
        error: "Only fans can send chat messages",
      });
      return;
    }

    const text = response.locals.message as string;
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

      let moderation;

      try {
        moderation = await moderateChatMessage(text);
      } catch {
        response.status(503).json({
          error: "Chat moderation is temporarily unavailable",
        });
        return;
      }

      if (!moderation.approved) {
        response.status(422).json({
          error: "Message rejected by chat moderation",
          reason: moderation.reason,
        });
        return;
      }

      // Persist approved message before broadcasting.
      const savedMessage = await prisma.chatMessage.create({
        data: {
          matchId,
          userId: user.id,
          text: text,
        },
        select: {
          id: true,
          matchId: true,
          text: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });

      const event = {
        type: "chat" as const,
        id: savedMessage.id,
        matchId: savedMessage.matchId,
        user: savedMessage.user,
        text: savedMessage.text,
        createdAt: savedMessage.createdAt.toISOString(),
      };

      chatBus.publish(event);

      response.status(201).json({
        message: event,
      });
    } catch (error) {
      console.error("Chat message failed:", error);

      response.status(500).json({
        error: "Failed to send chat message",
      });
    }
  },
);
