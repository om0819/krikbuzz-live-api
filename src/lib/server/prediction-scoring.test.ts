
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  getPredictionBucket,
  getPredictionPoints,
} from "./ball-write.js";

describe("prediction bucket calculation", () => {
  it("classifies 0 runs as ZERO_TO_FIVE", () => {
    assert.equal(getPredictionBucket(0), "ZERO_TO_FIVE");
  });

  it("classifies 5 runs as ZERO_TO_FIVE", () => {
    assert.equal(getPredictionBucket(5), "ZERO_TO_FIVE");
  });

  it("classifies 6 runs as SIX_TO_TEN", () => {
    assert.equal(getPredictionBucket(6), "SIX_TO_TEN");
  });

  it("classifies 10 runs as SIX_TO_TEN", () => {
    assert.equal(getPredictionBucket(10), "SIX_TO_TEN");
  });

  it("classifies 11 runs as ELEVEN_PLUS", () => {
    assert.equal(getPredictionBucket(11), "ELEVEN_PLUS");
  });
});

describe("prediction points", () => {
  it("awards 10 points for an exact prediction", () => {
    assert.equal(
      getPredictionPoints("ZERO_TO_FIVE", "ZERO_TO_FIVE"),
      10,
    );
  });

  it("awards 3 points for an adjacent prediction", () => {
    assert.equal(
      getPredictionPoints("ZERO_TO_FIVE", "SIX_TO_TEN"),
      3,
    );
  });

  it("awards 0 points for a distant prediction", () => {
    assert.equal(
      getPredictionPoints("ZERO_TO_FIVE", "ELEVEN_PLUS"),
      0,
    );
  });

  it("awards 3 points for adjacency in the reverse direction", () => {
    assert.equal(
      getPredictionPoints("ELEVEN_PLUS", "SIX_TO_TEN"),
      3,
    );
  });
});
