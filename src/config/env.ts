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

  GROQ_API_KEY: z
    .string()
    .min(1)
    .optional(),

  GROQ_MODEL: z
    .string()
    .default("llama-3.3-70b-versatile"),
});

export const env = envSchema.parse(process.env);
