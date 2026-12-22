
export type ExtraType =
  | "NONE"
  | "WIDE"
  | "NO_BALL"
  | "BYE"
  | "LEG_BYE"
  | "PENALTY";

export interface DeliveryInput {
  batterRuns: number;
  extraRuns: number;
  extraType: ExtraType;
  isWicket: boolean;
}

export interface InningsScore {
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface DeliveryResult {
  totalRuns: number;
  isLegal: boolean;
  overNumber: number;
  ballNumber: number;
  updatedScore: InningsScore;
  runRate: number;
}

export function calculateDelivery(
  current: InningsScore,
  delivery: DeliveryInput,
): DeliveryResult {
  const values = [
    current.runs,
    current.wickets,
    current.legalBalls,
    delivery.batterRuns,
    delivery.extraRuns,
  ];

  if (
    values.some((value) => !Number.isInteger(value) || value < 0)
  ) {
    throw new Error("Scores and delivery runs must be non-negative integers");
  }

  if (
    delivery.extraType === "WIDE" &&
    delivery.extraRuns < 1
  ) {
    throw new Error("A wide must include at least one extra run");
  }

  if (
    delivery.extraType === "NO_BALL" &&
    delivery.extraRuns < 1
  ) {
    throw new Error("A no-ball must include at least one extra run");
  }

  const isLegal =
    delivery.extraType !== "WIDE" &&
    delivery.extraType !== "NO_BALL";

  const totalRuns = delivery.batterRuns + delivery.extraRuns;

  const legalBalls =
    current.legalBalls + (isLegal ? 1 : 0);

  const wickets =
    current.wickets + (delivery.isWicket ? 1 : 0);

  const runs = current.runs + totalRuns;

  const overNumber = Math.floor(current.legalBalls / 6) + 1;
  const ballNumber = (current.legalBalls % 6) + 1;

  const overs = legalBalls / 6;

  const runRate =
    overs === 0 ? 0 : Number((runs / overs).toFixed(2));

  return {
    totalRuns,
    isLegal,
    overNumber,
    ballNumber,
    updatedScore: {
      runs,
      wickets,
      legalBalls,
    },
    runRate,
  };
}
