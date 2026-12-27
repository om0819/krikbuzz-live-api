if (process.env.NODE_ENV !== "test" || process.env.GROQ_API_KEY !== "test-mock")
  throw Error("Test only");
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith("https://api.groq.com/"))
    throw Error("Unexpected fetch");
  const request = JSON.parse(opts.body);
  const content = request.response_format
    ? JSON.stringify({
        approved: !opts.body.includes("blocked"),
        reason: "mock",
      })
    : request.messages[0].content.startsWith("Write one concise")
      ? JSON.parse(request.messages[1].content)
          .map((options) => options[0])
          .join("")
      : "0";
  return Response.json({ choices: [{ message: { content } }] });
};
