type Frame = {
  cycleNumber: number;
  inningsNumber: number;
  runs: number;
  legalBalls: number;
  wickets: number;
};
export function frames<T extends Frame>(ordered: T[]) {
  const last = ordered.at(-1),
    first = ordered.at(-2);
  if (
    last?.inningsNumber === 2 &&
    first &&
    first.cycleNumber === last.cycleNumber &&
    !last.legalBalls &&
    !last.wickets &&
    !last.runs &&
    first.legalBalls < 120 &&
    first.wickets < 10
  )
    return ordered.slice(0, -1);
  return ordered;
}
