
import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateDelivery,
  type DeliveryInput,
  type InningsScore,
} from "./scoring.js";

const initialScore: InningsScore = {
  runs: 0,
  wickets: 0,
  legalBalls: 0,
};

function delivery(
  overrides: Partial<DeliveryInput> = {},
): DeliveryInput {
  return {
    batterRuns: 0,
    extraRuns: 0,
    extraType: "NONE",
    isWicket: false,
    ...overrides,
  };
}

test("normal boundary adds four runs and one legal ball", () => {
  const result = calculateDelivery(
    initialScore,
    delivery({ batterRuns: 4 }),
  );

  assert.equal(result.totalRuns, 4);
  assert.deepEqual(result.updatedScore, {
    runs: 4,
    wickets: 0,
    legalBalls: 1,
  });
});

test("wide adds an extra run without consuming a legal ball", () => {
  const result = calculateDelivery(
    initialScore,
    delivery({
      extraRuns: 1,
      extraType: "WIDE",
    }),
  );

  assert.equal(result.totalRuns, 1);
  assert.equal(result.isLegal, false);
  assert.equal(result.updatedScore.legalBalls, 0);
});

test("no-ball adds batter and extra runs without consuming a legal ball", () => {
  const result = calculateDelivery(
    initialScore,
    delivery({
      batterRuns: 2,
      extraRuns: 1,
      extraType: "NO_BALL",
    }),
  );

  assert.equal(result.totalRuns, 3);
  assert.equal(result.isLegal, false);
  assert.equal(result.updatedScore.runs, 3);
  assert.equal(result.updatedScore.legalBalls, 0);
});

test("bye consumes a legal ball", () => {
  const result = calculateDelivery(
    initialScore,
    delivery({
      extraRuns: 2,
      extraType: "BYE",
    }),
  );

  assert.equal(result.totalRuns, 2);
  assert.equal(result.isLegal, true);
  assert.equal(result.updatedScore.legalBalls, 1);
});

test("wicket increments wicket count", () => {
  const result = calculateDelivery(
    initialScore,
    delivery({
      isWicket: true,
    }),
  );

  assert.equal(result.updatedScore.wickets, 1);
});

test("seventh legal delivery starts the next over", () => {
  const result = calculateDelivery(
    {
      runs: 10,
      wickets: 0,
      legalBalls: 6,
    },
    delivery({ batterRuns: 1 }),
  );

  assert.equal(result.overNumber, 2);
  assert.equal(result.ballNumber, 1);
  assert.equal(result.updatedScore.legalBalls, 7);
});

test("invalid negative runs are rejected", () => {
  assert.throws(
    () =>
      calculateDelivery(
        initialScore,
        delivery({ batterRuns: -1 }),
      ),
    /non-negative integers/,
  );
});

// Boundary tests

test("119 legal balls accepts the final legal delivery", () => {
  const result = calculateDelivery(
    {
      runs: 150,
      wickets: 5,
      legalBalls: 119,
    },
    delivery({ batterRuns: 1 }),
  );

  assert.equal(result.updatedScore.legalBalls, 120);
  assert.equal(result.overNumber, 20);
  assert.equal(result.ballNumber, 6);
});

test("120 legal balls rejects another delivery", () => {
  assert.throws(
    () =>
      calculateDelivery(
        {
          runs: 150,
          wickets: 5,
          legalBalls: 120,
        },
        delivery(),
      ),
    /Innings is already complete/,
  );
});

test("wide at 119 legal balls does not consume the final legal ball", () => {
  const result = calculateDelivery(
    {
      runs: 150,
      wickets: 5,
      legalBalls: 119,
    },
    delivery({
      extraRuns: 1,
      extraType: "WIDE",
    }),
  );

  assert.equal(result.isLegal, false);
  assert.equal(result.updatedScore.legalBalls, 119);
  assert.equal(result.updatedScore.runs, 151);
});

test("9 wickets accepts the tenth wicket", () => {
  const result = calculateDelivery(
    {
      runs: 150,
      wickets: 9,
      legalBalls: 100,
    },
    delivery({ isWicket: true }),
  );

  assert.equal(result.updatedScore.wickets, 10);
});

test("10 wickets rejects another delivery", () => {
  assert.throws(
    () =>
      calculateDelivery(
        {
          runs: 150,
          wickets: 10,
          legalBalls: 100,
        },
        delivery(),
      ),
    /Innings is already complete/,
  );
});

test("invalid wicket count above 10 is rejected", () => {
  assert.throws(
    () =>
      calculateDelivery(
        {
          runs: 150,
          wickets: 11,
          legalBalls: 100,
        },
        delivery(),
      ),
    /Invalid innings wicket count/,
  );
});

test("invalid legal ball count above 120 is rejected", () => {
  assert.throws(
    () =>
      calculateDelivery(
        {
          runs: 150,
          wickets: 5,
          legalBalls: 121,
        },
        delivery(),
      ),
    /Invalid innings legal-ball count/,
  );
});
