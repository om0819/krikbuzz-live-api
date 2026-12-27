const saved = JSON.parse(localStorage.getItem("savedScore") || "null");
if (saved) {
  document.querySelector("p").textContent =
    "Saved " + new Date(saved.time).toLocaleString();
  for (const m of saved.list) {
    const block = document.createElement("article");
    const h = document.createElement("h2");
    h.textContent = m.homeTeam + " vs " + m.awayTeam;
    block.append(h);
    for (const i of m.innings.filter(
      (i) => i.cycleNumber === m.innings.at(-1).cycleNumber,
    )) {
      const row = document.createElement("p");
      row.textContent =
        i.battingTeam +
        " " +
        i.runs +
        "/" +
        i.wickets +
        " (" +
        Math.floor(i.legalBalls / 6) +
        "." +
        (i.legalBalls % 6) +
        " ov)";
      block.append(row);
    }
    document.querySelector("section").append(block);
  }
}
window.addEventListener("online", () => location.reload());
