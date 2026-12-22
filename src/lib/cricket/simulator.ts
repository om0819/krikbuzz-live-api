
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { saveBall } from "../server/ball-write.js";

const DELIVERY_INTERVAL_MS = 2_500;
const MAX_LEGAL_BALLS = 120;

export type BallBroadcast = (ball: {
  id: string;
  matchId: string;
  seq: number;
  inningsId: string;
  overNumber: number;
  ballNumber: number;
  batterRuns: number;
  extraRuns: number;
  extraType: string;
  isWicket: boolean;
  isLegal: boolean;
  occurredAt: Date;
}) => void;

function randomInt(max: number): number {
  return Math.floor(Math.random() * max);
}

function generateDelivery() {
  const chance = Math.random();

  if (chance < 0.07) {
    return {
      batterRuns: 0,
      extraRuns: 1 + randomInt(2),
      extraType: "WIDE" as const,
      isWicket: false,
    };
  }

  if (chance < 0.10) {
    return {
      batterRuns: randomInt(4),
      extraRuns: 1,
      extraType: "NO_BALL" as const,
      isWicket: false,
    };
  }

const runOptions = [0, 0, 1, 1, 2, 3, 4, 4, 6] as const;
const batterRuns = runOptions[randomInt(runOptions.length)]!;
  const isWicket = Math.random() < 0.05;

  return {
    batterRuns,
    extraRuns: 0,
    extraType: "NONE" as const,
    isWicket,
  };
}

export class BallSimulator {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly matchId: string,
    private readonly onBall: BallBroadcast,
  ) {}

  start() {
    if (this.running) return;

    this.running = true;
    console.log(`Ball simulator started for match ${this.matchId}`);

    void this.tick();
  }

  stop() {
    this.running = false;

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }

    console.log(`Ball simulator stopped for match ${this.matchId}`);
  }

  private scheduleNext() {
    if (!this.running) return;

    this.timer = setTimeout(() => {
      void this.tick();
    }, DELIVERY_INTERVAL_MS);
  }

  private async getActiveInnings() {
    const inningsList = await prisma.innings.findMany({
      where: { matchId: this.matchId },
      orderBy: { inningsNumber: "desc" },
      take: 1,
    });

    const current = inningsList[0];

    if (!current) {
      throw new Error("No innings found for demo match");
    }

    if (
      current.wickets < 10 &&
      current.legalBalls < MAX_LEGAL_BALLS
    ) {
      return current;
    }

    const match = await prisma.match.findUnique({
      where: { id: this.matchId },
    });

    if (!match) {
      throw new Error("Match not found");
    }

    const nextNumber = current.inningsNumber + 1;
    const battingTeam =
      nextNumber % 2 === 1 ? match.homeTeam : match.awayTeam;
    const bowlingTeam =
      nextNumber % 2 === 1 ? match.awayTeam : match.homeTeam;

    return prisma.innings.create({
      data: {
        matchId: this.matchId,
        inningsNumber: nextNumber,
        battingTeam,
        bowlingTeam,
      },
    });
  }

  private async tick() {
    if (!this.running) return;

    try {
      const innings = await this.getActiveInnings();
      const delivery = generateDelivery();

      const ball = await saveBall({
        matchId: this.matchId,
        inningsId: innings.id,
        clientEventId: randomUUID(),
        ...delivery,
      });

      this.onBall({
        id: ball.id,
        matchId: ball.matchId,
        seq: ball.seq,
        inningsId: ball.inningsId,
        overNumber: ball.overNumber,
        ballNumber: ball.ballNumber,
        batterRuns: ball.batterRuns,
        extraRuns: ball.extraRuns,
        extraType: ball.extraType,
        isWicket: ball.isWicket,
        isLegal: ball.isLegal,
        occurredAt: ball.occurredAt,
      });

      console.log(
        `Match ${this.matchId} | seq ${ball.seq} | ${ball.overNumber}.${ball.ballNumber} | ${delivery.isWicket ? "WICKET" : `${ball.batterRuns + ball.extraRuns} runs`}`,
      );
    } catch (error) {
      console.error("Simulator delivery failed:", error);
    } finally {
      this.scheduleNext();
    }
  }
}
