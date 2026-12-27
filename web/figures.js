// The API exposes player IDs but no roster. Report only observed deliveries.
export function figures(balls, esc) {
  if (!balls.length) return "";
  const last = balls.at(-1).inningsId;
  const events = balls.filter((b) => b.inningsId === last);
  const bat = new Map(),
    bowl = new Map();
  for (const b of events) {
    const hitter = bat.get(b.batterId) || [0, 0],
      pitcher = bowl.get(b.bowlerId) || [0, 0];
    hitter[0] += b.batterRuns;
    if (!String(b.extraType).includes("WIDE")) hitter[1]++;
    pitcher[0] += b.isLegal !== false ? 1 : 0;
    pitcher[1] +=
      b.batterRuns + (/WIDE|NO_BALL/.test(b.extraType) ? b.extraRuns : 0);
    bat.set(b.batterId, hitter);
    bowl.set(b.bowlerId, pitcher);
  }
  const rows = (data, title, a, b) =>
    '<div class="stats"><b>' +
    title +
    "</b><b>" +
    a +
    "</b><b>" +
    b +
    "</b>" +
    Array.from(
      data,
      ([name, [x, y]]) =>
        "<span>" +
        esc(name) +
        "</span><span>" +
        x +
        "</span><span>" +
        y +
        "</span>",
    ).join("") +
    "</div>";
  return (
    "<h3>Latest innings · " +
    events.length +
    " recorded deliveries</h3>" +
    rows(bat, "Batter", "Runs", "Balls") +
    rows(bowl, "Bowler", "Legal balls", "Runs")
  );
}
