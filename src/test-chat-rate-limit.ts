
const token = process.env.TEST_FAN_TOKEN;

if (!token) {
  throw new Error("TEST_FAN_TOKEN is missing.");
}

const requests = Array.from({ length: 6 }, (_, index) =>
  fetch("http://localhost:4000/api/matches/demo/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      text: `Concurrent rate limit test ${index + 1}`,
    }),
  }).then(async (response) => ({
    request: index + 1,
    status: response.status,
    body: await response.json(),
  }))
);

const results = await Promise.all(requests);

console.table(
  results.map(({ request, status }) => ({ request, status }))
);

const blocked = results.filter((result) => result.status === 429);

console.log(
  blocked.length > 0
    ? "PASS: Rate limiter blocked excess requests."
    : "FAIL: All requests were accepted."
);
