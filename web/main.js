import { figures } from "./figures";
import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow/latin-700.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow-condensed/latin-800-italic.css";
import {
  createIcons,
  Radio,
  Trophy,
  Target,
  Send,
  UserRound,
  MessagesSquare,
  MapPin,
  ChevronRight,
  X,
  Smile,
  Maximize2,
  Minimize2,
} from "lucide";
import { sample, chat, fans } from "./data";
import { demo, api, stream } from "./api";
import "./style.css";
const $ = (s) => document.querySelector(s),
  icons = () =>
    createIcons({
      icons: {
        Radio,
        Trophy,
        Target,
        Send,
        UserRound,
        MessagesSquare,
        MapPin,
        ChevronRight,
        X,
        Smile,
        Maximize2,
        Minimize2,
      },
    });
const icon = (n) => `<i data-lucide="${n}"></i>`,
  esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const flags = {
  India: "in",
  Australia: "au",
  England: "gb-eng",
  "South Africa": "za",
  Pakistan: "pk",
  "New Zealand": "nz",
  Bangladesh: "bd",
  "Sri Lanka": "lk",
};
const asset = (name) => window.embedded?.[name] || "/" + name;
const flag = (t) =>
  flags[t] ? `<img alt="" src="${asset(flags[t] + ".svg")}">` : "";
const overs = (n) => Math.floor(n / 6) + "." + (n % 6);
let list = [],
  idx = 0,
  balls = [],
  messages = [],
  board = [],
  tab = "Commentary",
  user,
  stop,
  epoch = 0,
  more = false;
const match = () => list[idx],
  route = () => "matches/" + encodeURIComponent(match().id) + "/";
const innings = (m) =>
  m.innings.filter((i) => i.cycleNumber === m.innings.at(-1)?.cycleNumber);
function summary(m) {
  const inn = innings(m),
    a = inn.at(-1),
    first = inn[0],
    live = m.status === "LIVE",
    done = m.status === "COMPLETED";
  const need =
      first?.legalBalls === 0 && first?.runs === 0
        ? NaN
        : first?.runs + 1 - a?.runs,
    left = 120 - a?.legalBalls;
  let note = m.startedAt
    ? new Date(m.startedAt).toLocaleString()
    : "Start time to be announced";
  if (a)
    note =
      inn.length === 1 || isNaN(need)
        ? a.battingTeam + " innings"
        : need <= 0
          ? a.battingTeam + " won by " + (10 - a.wickets) + " wickets"
          : done || left <= 0 || a.wickets >= 10
            ? need === 1
              ? "Match tied"
              : first.battingTeam + " won by " + (need - 1) + " runs"
            : a.battingTeam + " need " + need + " runs from " + left + " balls";
  return {
    a,
    live,
    note,
    need,
    left,
    label: live ? "Live" : done ? "Result" : "Upcoming",
    over: Math.ceil(a?.legalBalls / 6) + 1,
  };
}
function teams(m, large = false) {
  return [m.homeTeam, m.awayTeam]
    .map((t) => {
      const i = innings(m).find((x) => x.battingTeam === t);
      return `<div class="team">${flag(t)}${esc(t)}<strong>${i ? i.runs + "/" + i.wickets : ""}</strong><small>${i ? "(" + overs(i.legalBalls) + (large ? " ov" : "") + ")" : ""}</small></div>`;
    })
    .join("");
}
$("#app").innerHTML =
  `<header><div class="wrap"><div class="brand"><b></b>KRiKBUZZ <em>LIVE</em></div><nav>${["Matches", "Predictions", "Leaderboard"].map((s, i) => `<button data-nav="${i}">${icon(["radio", "target", "trophy"][i])}${s}</button>`).join("")}<button id="question">Ask the match</button></nav><span id="status">${demo ? "Demo mode" : "Connecting"}</span><button id="account"></button></div></header><main class="wrap"><section></section><div class="grid"><article><div id="hero" aria-live="polite" aria-atomic="true">Loading match…</div><button id="jump">Match chat ↓</button><div class="panel"><div id="tabs"></div><div id="content"></div></div></article><aside class="panel"><h2>${icon("messages-square")} Match chat <button aria-label="Expand chat" id="expand">${icon("maximize-2")}</button></h2><div id="log" role="log"></div><form id="compose"><input aria-label="Message" maxlength="500" required placeholder="Join the conversation…"><button type="button" id="emoji" aria-label="Emoji">${icon("smile")}</button><button aria-label="Send">${icon("send")}</button></form><div hidden id="tray">🔥 👏 🏏 ❤️ 😍 🙌 😂</div></aside></div></main><div role="alert" hidden></div>`;
let timer;
function warn(e) {
  const el = $("[role=alert]");
  el.textContent = e.message || e;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 5000);
}
function account() {
  $("#account").innerHTML =
    icon("user-round") + esc(user?.name || (demo ? "Demo fan" : "Sign in"));
  icons();
}
function draw() {
  if (!demo)
    try {
      localStorage.setItem(
        "savedScore",
        JSON.stringify({ time: Date.now(), list }),
      );
    } catch {}
  const focusIndex = document.activeElement?.dataset?.index;
  $("section").innerHTML = list
    .map((m, j) => {
      const { label, note, live } = summary(m);
      return `<button class="fixture ${j === idx ? "selected" : ""}" data-index="${j}"><div class="meta"><b class="${live ? "red" : ""}">${live ? "● " : ""}${label}</b> T20 &nbsp;·&nbsp; ${esc(m.venue.split(",").at(-1))}</div>${teams(m)}<div class="note">${esc(note)}</div></button>`;
    })
    .join("");
  if (focusIndex !== undefined)
    document
      .querySelectorAll(".fixture")
      [Number(focusIndex)]?.focus({ preventScroll: true });
  const m = match(),
    { a, label, note, live, need, left } = summary(m);
  $("#hero").innerHTML =
    `<div class="line"><b class="badge ${live ? "live" : ""}">${live ? "● " : ""}${label}</b> T20 &nbsp; / &nbsp; ${a ? "Innings " + a.inningsNumber : "Preview"}</div>${teams(m, true)}<div class="chase">${esc(note)}</div><div class="line bottom">${a ? `CRR <b>${((a.runs * 6) / (a.legalBalls || 1)).toFixed(2)}</b> ${live && a.inningsNumber === 2 && left > 0 && need > 0 ? "RRR <b>" + ((need * 6) / left).toFixed(2) + "</b>" : ""}` : ""}<span>${icon("map-pin")}${esc(m.venue)}</span></div>`;
  renderTab();
}
const tabs = ["Commentary", "Scorecard", "Predictions", "Leaderboard"];
function renderTab() {
  const focused = document.activeElement;
  const selected = $("#vote input:checked")?.value,
    previous = $("#vote")?.dataset.key;

  document
    .querySelectorAll("nav button")
    .forEach((b, j) =>
      b.classList.toggle("active", j === Math.max(0, tabs.indexOf(tab) - 1)),
    );
  if (
    !$("#tabs [aria-current=true]") ||
    $("#tabs [aria-current=true]").textContent !== tab
  )
    $("#tabs").innerHTML = tabs
      .map(
        (t) =>
          `<button class="${t === tab ? "active" : ""}" aria-current="${t === tab}" data-tab="${t}">${t}</button>`,
      )
      .join("");
  const m = match(),
    { a, live, over } = summary(m);
  const recent = balls.slice(-120).reverse();
  const mark = (b) => (b.isWicket ? "W" : b.batterRuns + b.extraRuns);
  const chip = (b) =>
    `<b class="chip c${mark(b)}">${mark(b)}${b.isLegal === false ? "+" : ""}</b>`;
  let html = "";
  if (tab === "Commentary" && balls.length) {
    html =
      `<div class="recent">Recent balls ${balls.slice(-8).map(chip).join("")}</div>` +
      recent
        .map(
          (b, j) =>
            `${j && b.inningsId !== recent[j - 1].inningsId ? "<h3>Earlier innings</h3>" : ""}<div class="event"><strong>${b.overNumber - 1}.${b.ballNumber}</strong>${chip(b)}<div>${esc(b.bowlerId || "Bowler")} to ${esc(b.batterId || "batter")}, <b>${b.isWicket ? "Wicket! " + esc(b.wicketType) : b.extraRuns ? mark(b) + " total · " + esc(b.extraType) : { 0: "no run", 4: "FOUR!", 6: "SIX!" }[mark(b)] || mark(b) + " run" + (mark(b) === 1 ? "" : "s")}</b>${b.commentary ? "<br>" + esc(b.commentary) : ""}</div></div>`,
        )
        .join("");
  }
  if (tab === "Scorecard")
    html = [...m.innings]
      .reverse()
      .map(
        (i) =>
          `<div class="event">${flag(i.battingTeam)}<div><b>${esc(i.battingTeam)}</b><br>Cycle ${i.cycleNumber} · Innings ${i.inningsNumber}</div><strong style="margin-left:auto">${i.runs}/${i.wickets} (${overs(i.legalBalls)} ov)</strong></div>`,
      )
      .join("");
  if (tab === "Scorecard")
    html +=
      figures(balls, esc) + (m.summary ? "<p>" + esc(m.summary) + "</p>" : "");
  if (tab === "Predictions") {
    const key = JSON.stringify([
      demo,
      user?.id,
      m.id,
      a?.cycleNumber,
      a?.inningsNumber,
      over,
    ]);
    const pick = sessionStorage.getItem(key);
    html =
      live &&
      a &&
      a.wickets < 10 &&
      over <= 20 &&
      !(
        a.id &&
        balls.at(-1)?.inningsId === a.id &&
        balls.at(-1)?.overNumber === over
      )
        ? `<div class="pick">INNINGS ${a.inningsNumber} &nbsp; / &nbsp; OVER ${over}<h2>How many runs will ${esc(a.battingTeam)} score in over ${over}?</h2>${pick ? "Your pick · " + esc(pick) + " runs" : `<form id="vote" data-key="${esc(key)}">${["0-5", "6-10", "11+"].map((v) => `<label><input type="radio" name="bucket" value="${v}" required> ${v} runs</label>`).join("")}<button>Lock prediction</button></form>`}</div>`
        : "<p>No over is open for predictions right now.</p>";
    $("#content").innerHTML = html;
    if (previous === key && selected && $("#vote"))
      $('#vote input[value="' + selected + '"]').checked = true;
    if (focused?.name === "bucket" && previous === key)
      $("#vote input:checked")?.focus({ preventScroll: true });
    if ($("#vote"))
      $("#vote").onsubmit = async (e) => {
        e.preventDefault();
        if (!authorized()) return;
        const bucket = new FormData(e.target).get("bucket");
        e.submitter.disabled = true;
        try {
          if (!demo)
            await api(route() + "predictions", {
              bucket,
              over,
              innings: a.inningsNumber,
            });
          sessionStorage.setItem(key, bucket);
          renderTab();
        } catch (err) {
          warn(err);
          e.submitter.disabled = false;
        }
      };
    icons();
    return;
  }
  if (tab === "Leaderboard" && board.length)
    html =
      '<div class="rank"><b>Rank</b><b>Fan</b><b>Picks</b><b>Points</b></div>' +
      board
        .map(
          (r) =>
            `<div class="rank"><strong>#${r.rank}</strong>${esc(r.user?.name || "Fan")}<span>${r.predictions}</span><b>${r.points}</b></div>`,
        )
        .join("");
  $("#content").innerHTML =
    html ||
    `<p>${tab === "Leaderboard" ? "No ranked predictions yet." : "Waiting for the first delivery."}</p>`;
  icons();
}
function renderChat(older = false) {
  const log = $("#log"),
    before = log.scrollHeight,
    top = log.scrollTop;
  log.innerHTML =
    (more ? '<button id="older">Earlier messages</button>' : "") +
      messages
        .map(
          (m) =>
            `<div class="msg">${m.photo ? '<img alt="" src="' + asset(m.photo + ".jpg") + '">' : "<b>" + esc(m.user.name[0]) + "</b>"}<div><strong>${esc(m.user.name)}</strong><time>${new Date(m.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</time><div>${esc(m.text)}</div></div></div>`,
        )
        .join("") || "<p>Start the conversation.</p>";
  if (older) log.scrollTop = top + log.scrollHeight - before;
  else if (
    !before ||
    before - top - log.clientHeight < 80 ||
    (top === 0 && !older && messages.length <= 50)
  )
    log.scrollTop = log.scrollHeight;
  if ($("#older")) $("#older").onclick = () => historyPage(true, epoch);
}
function merge(arr) {
  messages = [
    ...new Map([...messages, ...arr].map((m) => [m.id, m])).values(),
  ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}
async function historyPage(older, n) {
  try {
    const page = (
      await api(
        route() +
          "chat?limit=50" +
          (older
            ? "&before=" +
              encodeURIComponent(messages[0].createdAt) +
              "&beforeId=" +
              encodeURIComponent(messages[0].id)
            : ""),
      )
    ).messages;
    if (epoch !== n) return;
    more = page.length === 50;
    merge(page);
    renderChat(older);
  } catch (e) {
    warn(e);
  }
}
let revision = 0;
async function refresh() {
  const r = ++revision,
    n = epoch;
  try {
    const [scores, ranks] = await Promise.all([
      api("matches"),
      api(route() + "leaderboard").catch((e) => {
        warn(e);
        return null;
      }),
    ]);
    if (r !== revision || n !== epoch) return;
    const id = match().id,
      j = scores.matches.findIndex((m) => m.id === id);
    if (j < 0) return;
    idx = j;
    list = scores.matches;
    if (ranks) board = ranks.leaderboard;
    draw();
  } catch (e) {
    warn(e);
  }
}
async function select(j) {
  stop?.();
  const n = ++epoch;
  idx = j;
  tab = "Commentary";
  balls = [];
  messages = [];
  board = [];
  more = false;
  $("#compose input").value = "";
  $("#log").scrollTop = 0;
  if (demo) {
    balls = match().balls;
    messages = chat(j).concat(JSON.parse(sessionStorage["chat" + j] || "[]"));
    board =
      j === 2
        ? []
        : fans.map((name, k) => ({
            user: { name },
            rank: k + 1,
            points: 80 - k * 10,
            predictions: 10,
          }));
    draw();
    renderChat();
    return;
  }
  draw();
  renderChat();
  const since = () => balls.at(-1)?.seq || 0;
  try {
    const data = await api(
      route() + "balls?since=" + Math.max(0, (match().lastSeq || 0) - 400),
    );
    if (epoch !== n) return;
    balls = data.balls;
    renderTab();
  } catch (e) {
    warn(e);
  }
  if (epoch !== n) return;
  historyPage(false, n);
  refresh();
  stop = stream(
    match().id,
    since,
    (kind, item) => {
      if (n !== epoch) return;
      if (kind === "insight") {
        if (item.commentary) {
          const ball = balls.find((b) => b.seq === item.seq);
          if (ball) {
            ball.commentary = item.commentary;
            if (tab === "Commentary") renderTab();
          }
        }
        if (item.summary) {
          match().summary = item.summary;
          if (tab === "Scorecard") renderTab();
        }
        return;
      }
      if (kind === "messages") {
        merge([item]);
        renderChat();
      } else if (item.seq > since()) {
        const cursor = since();
        balls.push(item);
        if (balls.length > 600) balls.shift();
        renderTab();
        refresh();
        if (!item.batterId || !item.bowlerId || item.seq !== cursor + 1) {
          api(route() + "balls?since=" + cursor)
            .then((data) => {
              if (n !== epoch) return;
              const bySeq = new Map(balls.map((ball) => [ball.seq, ball]));
              for (const ball of data.balls)
                bySeq.set(ball.seq, { ...bySeq.get(ball.seq), ...ball });
              balls = [...bySeq.values()].sort((x, y) => x.seq - y.seq);
              renderTab();
            })
            .catch(warn);
        }
      }
    },
    () => {
      historyPage(false, n);
      refresh();
    },
    (s) => ($("#status").textContent = s),
  );
}
function authorized() {
  if (demo || sessionStorage.token) return true;
  user = null;
  account();
  auth();
  return false;
}
const dialog = $("dialog");
function popup(html) {
  dialog.innerHTML =
    '<button aria-label="Close" id="close">' + icon("x") + "</button>" + html;
  $("#close").onclick = () => dialog.close();
  icons();
  dialog.showModal();
}
function auth(signup = false) {
  const title = signup ? "Create account" : "Sign in";
  popup(
    `<h2>${title}</h2><form id="auth">${signup ? '<label>Name<input name="name" required minlength="2" maxlength="80"></label>' : ""}<label>Email<input type="email" name="email" required></label><label>Password<input type="password" required minlength="${signup ? 8 : 1}" name="password"></label><output></output><button>${title}</button></form><button id="toggle">${signup ? "Already registered? Sign in" : "Create account"}</button>`,
  );
  $("#toggle").onclick = () => auth(!signup);
  $("#auth").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api(
        "auth/" + (signup ? "signup" : "login"),
        Object.fromEntries(new FormData(e.target)),
      );
      sessionStorage.token = data.token;
      user = data.user;
      account();
      dialog.close();
      if (match()) renderTab();
    } catch (err) {
      $("output").textContent = err.message;
    }
  };
}
$("#account").onclick = () => {
  if (demo)
    return popup(
      "<h2>Demo fan</h2><p>Scores and rankings are examples. Messages and predictions stay in this tab. Connect the API to sign in and play with other fans.</p>",
    );
  if (!user) return auth();
  popup(
    `<h2>${esc(user.name)}</h2><p>${esc(user.email)} · ${esc(user.role)}</p>${user.role === "ADMIN" && match() ? '<button id="simulate">Simulate match</button>' : ""}<button id="logout">Sign out</button>`,
  );
  $("#logout").onclick = () => {
    sessionStorage.removeItem("token");
    user = null;
    account();
    dialog.close();
    if (match()) renderTab();
  };
  if ($("#simulate"))
    $("#simulate").onclick = async () => {
      if (demo)
        return ($("#simulate").textContent =
          "Simulation unavailable on this server");
      try {
        await api(route() + "simulate", {});
        dialog.close();
        refresh();
      } catch (e) {
        $("#simulate").textContent = e.message;
      }
    };
};
$("#compose").onsubmit = async (e) => {
  e.preventDefault();
  const input = $("#compose input"),
    text = input.value.trim(),
    n = epoch;
  if (!text || !match() || !authorized()) return;
  try {
    e.submitter.disabled = true;
    const message = demo
      ? { user: { name: "You" }, text, id: Date.now(), createdAt: Date.now() }
      : (await api(route() + "chat", { text })).message;
    if (n !== epoch) return;
    merge([message]);
    if (demo)
      sessionStorage["chat" + idx] = JSON.stringify(
        messages.filter((m) => !m.photo),
      );
    input.value = "";
    renderChat();
    $("#log").scrollTop = $("#log").scrollHeight;
  } catch (err) {
    if (!demo && !sessionStorage.token) authorized();
    else warn(err);
  } finally {
    e.submitter.disabled = false;
  }
};
$("#emoji").onclick = () => ($("#tray").hidden = !$("#tray").hidden);
$("#tray").innerHTML = $("#tray")
  .textContent.split(" ")
  .map((x) => "<button>" + x + "</button>")
  .join("");
$("#tray").onclick = (e) => {
  const i = $("#compose input");
  if (e.target.matches("button") && i.value.length < 498)
    i.value += e.target.textContent;
  $("#tray").hidden = true;
  i.focus();
};
$("#expand").onclick = () => {
  const full = $("aside").classList.toggle("full");
  $("#expand").innerHTML = icon(full ? "minimize-2" : "maximize-2");
  icons();
};
document.onclick = (e) => {
  const b = e.target.closest("button");
  if (!b || !match()) return;
  const d = b.dataset;
  if (d.index !== undefined) return select(+d.index);
  if (d.tab || d.nav !== undefined) {
    tab = d.tab || tabs[[0, 2, 3][+d.nav]];
    renderTab();
    if (d.nav !== undefined)
      $(+d.nav ? "#tabs" : "section").scrollIntoView({ block: "nearest" });
  }
};
function ask() {
  const n = epoch;
  popup(
    '<h2>Ask the match</h2><form id="ask"><label>Question<input required maxlength="300" placeholder="What’s the current score?"></label><button>Ask</button><output></output></form><div id="suggest"><button>Current score</button><button>Run rate</button><button>Last ball</button><button>Top scorer</button></div>',
  );
  const Voice = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (Voice) {
    const mic = document.createElement("button");
    mic.textContent = "Voice question";
    mic.type = "button";
    $("#ask").append(mic);
    mic.onclick = () => {
      const speech = new Voice();
      speech.lang = "en-IN";
      mic.textContent = "Listening…";
      speech.onresult = (e) => {
        $("#ask input").value = e.results[0][0].transcript;
      };
      speech.onerror = () => {
        $("output").textContent =
          "Voice unavailable. Please type your question.";
      };
      speech.onend = () => (mic.textContent = "Voice question");
      speech.start();
    };
  }
  $("#suggest").onclick = (e) => {
    if (e.target.matches("button")) {
      $("#ask input").value = e.target.textContent;
      $("#ask").requestSubmit();
    }
  };
  $("#ask").onsubmit = async (e) => {
    e.preventDefault();
    const out = $("output"),
      q = $("#ask input").value.trim(),
      { a } = summary(match()),
      b = balls.at(-1);
    if (!q || epoch !== n) return;
    try {
      if (!demo) {
        out.textContent = "Checking match data…";
        out.textContent = (await api(route() + "ask", { question: q })).answer;
        return;
      }
      const key = q.toLowerCase().replace(/[?!.]/g, "");
      out.textContent = !a
        ? "No innings yet."
        : /^(current score|what['’]s the current score|score|what is the score)$/.test(
              key,
            )
          ? a.battingTeam +
            " " +
            a.runs +
            "/" +
            a.wickets +
            " after " +
            overs(a.legalBalls) +
            " overs."
          : /^(current )?run rate$/.test(key)
            ? ((a.runs * 6) / (a.legalBalls || 1)).toFixed(2) +
              " runs per over."
            : key === "last ball" && b
              ? b.bowlerId +
                " to " +
                b.batterId +
                " · " +
                (b.isWicket ? "Wicket" : b.batterRuns + b.extraRuns + " runs")
              : "I can only answer the three match questions below with the available data.";
    } catch (err) {
      out.textContent = err.message;
    }
  };
}
$("#jump").onclick = () => $("aside").scrollIntoView();
$("#question").onclick = () => {
  if (match()) ask();
};
async function start() {
  account();
  try {
    if (demo) list = sample;
    else {
      await api("health");
      if (sessionStorage.token)
        try {
          user = (await api("auth/me")).user;
          account();
        } catch (e) {
          warn(e);
        }
      list = (await api("matches")).matches;
    }
    if (!list.length) throw Error("No matches available.");
    await select(
      Math.max(
        0,
        list.findIndex((m) => m.id === "demo"),
      ),
    );
  } catch (e) {
    $("main").innerHTML =
      "<p>" + esc(e.message) + ' <button id="retry">Retry</button></p>';
    $("#status").textContent = "Unavailable";
    $("#retry").onclick = () => location.reload();
  }
}
start();
if (import.meta.env.MODE === "production" && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
