
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { saveBall } from "../server/ball-write.js";

const DELIVERY_INTERVAL_MS = 2_000;
const MAX_LEGAL_BALLS = 120;
const MAX_WICKETS = 10;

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

  /**
   * Select or create the active innings.
   *
   * The Match row lock serializes innings transitions
   * across concurrent application instances.
   *
   * Cycle N, Innings 1 -> Cycle N, Innings 2
   * Cycle N, Innings 2 -> Cycle N+1, Innings 1
   */
  private async getActiveInnings() {
    return prisma.$transaction(
      async (tx) => {
        // Serialize innings selection and creation per match.
        const lockedMatches = await tx.$queryRaw<
          Array<{
            id: string;
            homeTeam: string;
            awayTeam: string;
          }>
        >`
          SELECT id, "homeTeam", "awayTeam"
          FROM "Match"
          WHERE id = ${this.matchId}
          FOR UPDATE
        `;

        const match = lockedMatches[0];

        if (!match) {
          throw new Error("Match not found");
        }

        // Always select the latest cycle and innings.
        const latest = await tx.innings.findFirst({
          where: {
            matchId: this.matchId,
          },
          orderBy: [
            { cycleNumber: "desc" },
            { inningsNumber: "desc" },
          ],
        });

        // Initialize a match with no innings.
        if (!latest) {
          console.log("Starting cycle 1, innings 1");

          return tx.innings.create({
            data: {
              matchId: this.matchId,
              cycleNumber: 1,
              inningsNumber: 1,
              battingTeam: match.homeTeam,
              bowlingTeam: match.awayTeam,
            },
          });
        }

        const isComplete =
          latest.wickets >= MAX_WICKETS ||
          latest.legalBalls >= MAX_LEGAL_BALLS;

        // Continue the latest innings if it is incomplete.
        if (!isComplete) {
          return latest;
        }

        // First innings completed: create second innings.
        if (latest.inningsNumber === 1) {
          console.log(
            `Starting cycle ${latest.cycleNumber}, innings 2`,
          );

          return tx.innings.create({
            data: {
              matchId: this.matchId,
              cycleNumber: latest.cycleNumber,
              inningsNumber: 2,
              battingTeam: match.awayTeam,
              bowlingTeam: match.homeTeam,
            },
          });
        }

        // Second innings completed: start a new cycle.
        if (latest.inningsNumber === 2) {
          const nextCycle = latest.cycleNumber + 1;

          console.log(
            `Starting new cycle ${nextCycle}, innings 1`,
          );

          return tx.innings.create({
            data: {
              matchId: this.matchId,
              cycleNumber: nextCycle,
              inningsNumber: 1,
              battingTeam: match.homeTeam,
              bowlingTeam: match.awayTeam,
            },
          });
        }

        throw new Error(
          `Unexpected innings number ${latest.inningsNumber} in cycle ${latest.cycleNumber}`,
        );
      },
      {
        timeout: 10_000,
      },
    );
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

      // Never broadcast an already-persisted duplicate event.
      if (!ball.created || !this.running) return;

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

      // Brief backoff after a failed database operation.
      this.nextDeliveryAt = Date.now() + 1_000;
    } finally {
      if (this.running) {
        const delay = this.nextDeliveryAt - Date.now();

        // Avoid bursts when a database operation takes too long.
        if (delay < -DELIVERY_INTERVAL_MS) {
          this.nextDeliveryAt = Date.now();
        }

        this.scheduleNext(this.nextDeliveryAt - Date.now());
      }
    }
  }
}
