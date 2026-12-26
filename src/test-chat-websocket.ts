
import { io, type Socket } from "socket.io-client";

const baseUrl = "http://localhost:4000";
const token = process.env.TEST_FAN_TOKEN;

if (!token) {
  throw new Error("TEST_FAN_TOKEN environment variable is required.");
}

function waitForConnect(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("WebSocket connection timed out")),
      8000
    );

    socket.once("connect", () => {
      clearTimeout(timeout);
      resolve();
    });

    socket.once("connect_error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function waitForChat(socket: Socket): Promise<any> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Chat event was not received")),
      10000
    );

    socket.once("chat", (message) => {
      clearTimeout(timeout);
      resolve(message);
    });
  });
}

const options = {
  path: "/ws",
  transports: ["websocket" as const],
  reconnection: false,
  query: {
    matchId: "demo",
    since: "999999999",
  },
};

const fanA = io(baseUrl, options);
const fanB = io(baseUrl, options);

try {
  await Promise.all([
    waitForConnect(fanA),
    waitForConnect(fanB),
  ]);

  console.log("Fan A connected:", fanA.id);
  console.log("Fan B connected:", fanB.id);

  const fanAReceived = waitForChat(fanA);
  const fanBReceived = waitForChat(fanB);

  const response = await fetch(`${baseUrl}/api/matches/demo/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      text: "WebSocket test: Hello from two connected fans!",
    }),
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(`Chat API failed (${response.status}): ${JSON.stringify(result)}`);
  }

  console.log("Message saved through HTTP.");

  const [messageA, messageB] = await Promise.all([
    fanAReceived,
    fanBReceived,
  ]);

  console.log("Fan A received:", messageA.text);
  console.log("Fan B received:", messageB.text);

  if (
    messageA.id !== messageB.id ||
    messageA.id !== result.message.id
  ) {
    throw new Error("The received messages do not match.");
  }

  console.log("PASS: Both fans received the same persisted chat event.");
} finally {
  fanA.disconnect();
  fanB.disconnect();
}
