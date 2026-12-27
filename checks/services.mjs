import "dotenv/config";
import Groq from "groq-sdk";
import { prisma } from "../dist/lib/prisma.js";
import { aiFailure, dbCode } from "../dist/recovery.js";
const mode = process.env.NODE_ENV ?? "development";
const variable =
  mode === "test"
    ? "TEST_DIRECT_URL"
    : mode === "production" || process.env.USE_POOLED_DATABASE === "true"
      ? "DATABASE_URL"
      : "DIRECT_URL";
try {
  const url = new URL(process.env[variable]);
  console.log(
    "Database setting",
    variable,
    "Neon pooler hostname",
    url.hostname.includes("-pooler."),
  );
  const result = await prisma.match.findUnique({
    where: { id: "demo" },
    select: { lastSeq: true, status: true },
  });
  console.log("Database read OK", result ?? "Demo not initialized");
} catch (error) {
  console.log("Database read failed", dbCode(error));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
const apiKey = process.env.GROQ_API_KEY;
if (!apiKey) {
  console.error("GROQ_API_KEY missing");
  process.exitCode = 1;
} else {
  const groq = new Groq({ apiKey, timeout: 12000, maxRetries: 0 });
  try {
    const response = await groq.chat.completions.create({
      model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
      messages: [
        {
          role: "user",
          content:
            "Write a single line of cricket commentary for a legal delivery with four runs and no wicket.",
        },
      ],
      max_completion_tokens: 512,
    });
    if (response.choices[0]?.message.content?.trim())
      console.log("Groq completion OK");
    else {
      console.warn("Groq returned no text");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("Groq request failed", aiFailure(error));
    process.exitCode = 1;
  }
}
