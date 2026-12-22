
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

const MAX_WICKETS = 10;
const MAX_LEGAL_BALLS = 120;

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

  if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Scores and delivery runs must be non-negative integers");
  }

  if (current.wickets > MAX_WICKETS) {
    throw new Error("Invalid innings wicket count");
  }

  if (current.legalBalls > MAX_LEGAL_BALLS) {
    throw new Error("Invalid innings legal-ball count");
  }

  if (current.wickets >= MAX_WICKETS) {
    throw new Error("Innings is already complete: 10 wickets");
  }

  if (current.legalBalls >= MAX_LEGAL_BALLS) {
    throw new Error("Innings is already complete: 20 overs");
  }

  if (typeof delivery.isWicket !== "boolean") {
    throw new Error("isWicket must be a boolean");
  }

  const validExtraTypes: ExtraType[] = [
    "NONE",
    "WIDE",
    "NO_BALL",
    "BYE",
    "LEG_BYE",
    "PENALTY",
  ];

  if (!validExtraTypes.includes(delivery.extraType)) {
    throw new Error("Invalid extra type");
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

  if (wickets > MAX_WICKETS) {
    throw new Error("An innings cannot exceed 10 wickets");
  }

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
