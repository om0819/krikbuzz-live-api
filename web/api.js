import { io } from "socket.io-client";
const base = (import.meta.env.VITE_API_URL || location.origin).replace(
  /\/$/,
  "",
);
export const demo = import.meta.env.VITE_SAMPLE === "true";
export async function api(path, body) {
  const token = sessionStorage.token;
  const res = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) sessionStorage.removeItem("token");
    throw Error(data.error || "Request failed");
  }
  return data;
}
export function stream(matchId, since, receive, refresh, status) {
  const socket = io(base, {
    path: "/ws",
    forceNew: true,
    transports: ["websocket"],
    query: { matchId, since: since() },
    autoConnect: false,
  });
  socket.io.on(
    "reconnect_attempt",
    () => (socket.io.opts.query.since = since()),
  );
  socket.on("connect", () => {
    status("Connected");
    refresh();
  });
  socket.on("disconnect", () => status("Offline"));
  socket.on("connect_error", () => status("Reconnecting"));
  socket.on("ball", (b) => receive("balls", b));
  socket.on("chat", (m) => receive("messages", m));
  socket.on("insight", (m) => receive("insight", m));
  socket.connect();
  return () => socket.disconnect();
}
