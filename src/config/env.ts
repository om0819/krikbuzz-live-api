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
    .min(32),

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
