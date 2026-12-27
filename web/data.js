const fixtures = [
  [
    "India",
    "Australia",
    "Wankhede Stadium, Mumbai",
    156,
    3,
    104,
    184,
    6,
    [1, 4, 0, 1, 6, 1, 0, 4],
  ],
  [
    "South Africa",
    "England",
    "Newlands, Cape Town",
    112,
    4,
    78,
    177,
    8,
    [1, 0, 4, 1, 2, 0],
  ],
  ["New Zealand", "Pakistan", "Eden Park, Auckland"],
  [
    "Sri Lanka",
    "Bangladesh",
    "R. Premadasa Stadium, Colombo",
    172,
    5,
    117,
    168,
    8,
    [2, 0, 1, 4, 1, 0, 2, 1, 4],
  ],
];
export const sample = fixtures.map(
  ([homeTeam, awayTeam, venue, r, w, l, target, lost, events], i) => ({
    id: "sample" + i,
    homeTeam,
    awayTeam,
    venue,
    status: i === 2 ? "UPCOMING" : i === 3 ? "COMPLETED" : "LIVE",
    innings: events
      ? [
          {
            cycleNumber: 1,
            inningsNumber: 1,
            battingTeam: awayTeam,
            runs: target,
            wickets: lost,
            legalBalls: 120,
          },
          {
            cycleNumber: 1,
            inningsNumber: 2,
            battingTeam: homeTeam,
            runs: r,
            wickets: w,
            legalBalls: l,
          },
        ]
      : [],
    balls:
      events?.map((batterRuns, j) => {
        const n = l - events.length + j;
        return {
          seq: j + 1,
          inningsId: "second",
          overNumber: 1 + Math.floor(n / 6),
          ballNumber: (n % 6) + 1,
          batterRuns,
          extraRuns: 0,
          bowlerId: ["Mitchell Starc", "Jofra Archer", "", "Taskin Ahmed"][i],
          batterId: [
            n > 101 ? "Suryakumar Yadav" : "Hardik Pandya",
            "Aiden Markram",
            "",
            "Kusal Mendis",
          ][i],
        };
      }) || [],
  }),
);
export const fans = [
  "Arjun Mehta",
  "Olivia Smith",
  "Rohan Das",
  "Maya Roy",
  "Sara Khan",
  "Tom Wilson",
];
export function chat(i) {
  return [
    [
      "What a shot! SKY is on fire today 🔥",
      "That cover drive was pure class.",
      "Starc has to nail those yorkers now.",
      "29 off 16. One big over and we’re there 🇮🇳",
      "Backing Hardik to finish this one!",
      "That crowd at Wankhede 😍",
    ],
    ["Markram looks set.", "Still plenty of time here."],
    ["Who opens for Pakistan?", "Hoping for a high scoring game!"],
    ["What a finish!", "Mendis made that look easy."],
  ][i].map((text, j) => ({
    id: j,
    user: { name: fans[j] },
    text,
    photo: [11, 47, 12, 32, 5, 52][j],
    createdAt: Date.now() - (7 - j) * 60000,
  }));
}
