
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { saveBall } from "../server/ball-write.js";

const DELIVERY_INTERVAL_MS = 2_000;
const MAX_LEGAL_BALLS = 120;

export type BallBroadcast = (ball: {
  id: string;
  matchId: string;
  seq: number;
  inningsId: string;
  cycleNumber: number;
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

  return {
    batterRuns: runOptions[randomInt(runOptions.length)]!,
    extraRuns: 0,
    extraType: "NONE" as const,
    isWicket: Math.random() < 0.05,
  };
}

export class BallSimulator {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextDeliveryAt = 0;

  constructor(
    private readonly matchId: string,
    private readonly onBall: BallBroadcast,
  ) {}

  start() {
    if (this.running) return;

    this.running = true;
    this.nextDeliveryAt = Date.now();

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

  private scheduleNext(delay: number) {
    if (!this.running) return;

    this.timer = setTimeout(() => {
      void this.tick();
    }, Math.max(0, delay));
  }

  
private async getActiveInnings() {
  const match = await prisma.match.findUnique({
    where: { id: this.matchId },
  });

  if (!match) {
    throw new Error("Match not found");
  }

  const latest = await prisma.innings.findFirst({
    where: { matchId: this.matchId },
    orderBy: [
      { cycleNumber: "desc" },
      { inningsNumber: "desc" },
    ],
  });

  const cycleNumber = latest?.cycleNumber ?? 1;

  // Always finish innings 1 before starting innings 2.
  for (const inningsNumber of [1, 2] as const) {
    const innings = await prisma.innings.findUnique({
      where: {
        matchId_cycleNumber_inningsNumber: {
          matchId: this.matchId,
          cycleNumber,
          inningsNumber,
        },
      },
    });

    if (
      innings &&
      innings.wickets < 10 &&
      innings.legalBalls < MAX_LEGAL_BALLS
    ) {
      return innings;
    }

    if (!innings) {
      const battingTeam =
        inningsNumber === 1 ? match.homeTeam : match.awayTeam;

      const bowlingTeam =
        inningsNumber === 1 ? match.awayTeam : match.homeTeam;

      console.log(
        `Starting cycle ${cycleNumber}, innings ${inningsNumber}`,
      );

      return prisma.innings.create({
        data: {
          matchId: this.matchId,
          cycleNumber,
          inningsNumber,
          battingTeam,
          bowlingTeam,
        },
      });
    }
  }

  // Both innings in this cycle are complete.
  const nextCycle = cycleNumber + 1;

  console.log(`Starting new match cycle ${nextCycle}`);

  return prisma.innings.create({
    data: {
      matchId: this.matchId,
      cycleNumber: nextCycle,
      inningsNumber: 1,
      battingTeam: match.homeTeam,
      bowlingTeam: match.awayTeam,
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

      if (!this.running) return;

      this.onBall({
        id: ball.id,
        matchId: ball.matchId,
        seq: ball.seq,
        inningsId: ball.inningsId,
        cycleNumber: ball.cycleNumber,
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
        `Match ${this.matchId} | cycle ${ball.cycleNumber} | seq ${ball.seq} | ${ball.overNumber}.${ball.ballNumber} | ${
          ball.isWicket
            ? "WICKET"
            : `${ball.batterRuns + ball.extraRuns} runs`
        }`,
      );

      this.nextDeliveryAt += DELIVERY_INTERVAL_MS;
    } catch (error) {
      console.error("Simulator delivery failed:", error);

      // Back off briefly after a failed database operation.
      this.nextDeliveryAt = Date.now() + 1_000;
    } finally {
      if (this.running) {
        const delay = this.nextDeliveryAt - Date.now();

        if (delay < -DELIVERY_INTERVAL_MS) {
          this.nextDeliveryAt = Date.now();
        }

        this.scheduleNext(this.nextDeliveryAt - Date.now());
      }
    }
  }
}
