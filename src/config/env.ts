
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z.coerce.number().int().positive().default(4000),

  WEB_ORIGIN: z
    .string()
    .url()
    .default("http://localhost:3000"),

  JWT_SECRET: z
    .string()
    .min(32, "37e22d7e0d0028f46a7f4517434089a4c1fc5e717000fca35110d3d996a7651ef843a2245f43abfae397418117ca4c5b"),

  JWT_EXPIRES_IN: z
    .string()
    .default("7d"),

  REDIS_URL: z
    .string()
    .url()
    .optional(),

  GROQ_API_KEY: z
    .string()
    .min(1)
    .optional(),

  GROQ_MODEL: z
    .string()
    .default("openai/gpt-oss-20b"),
});

export const env = envSchema.parse(process.env);

