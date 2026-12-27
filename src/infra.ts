import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
const url = process.env.REDIS_URL;
if (env.NODE_ENV === "production") {
  if (
    !url?.startsWith("rediss://") ||
    !env.GROQ_API_KEY ||
    !env.WEB_ORIGIN.startsWith("https://") ||
    !["require", "verify-full"].includes(
      new URL(process.env.DATABASE_URL!).searchParams.get("sslmode") ?? "",
    )
  )
    throw Error(
      "Production requires TLS Redis, Groq, HTTPS web origin and PostgreSQL sslmode=require",
    );
}
export const redis = url
  ? new Redis(url, {
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
      connectTimeout: 4000,
    })
  : null;
redis?.on("error", () => console.error("Redis connection error"));
export let draining = false;
export function drain() {
  draining = true;
}
export let subscriber: Redis | undefined;
export function subscribe() {
  subscriber = redis!.duplicate();
  subscriber.on("error", () => console.error("Redis subscriber error"));
  return subscriber;
}
export async function ready() {
  if (
    draining ||
    (redis && (redis.status !== "ready" || subscriber?.status !== "ready"))
  )
    return false;
  await Promise.all([prisma.$queryRaw`SELECT 1`, redis?.ping()]);
  return true;
}
const local = new Map<string, number[]>();
setInterval(() => {
  for (const [k, v] of local)
    if (v.at(-1)! < Date.now() - 60000) local.delete(k);
}, 60000).unref();
const script = `
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-tonumber(ARGV[1]))
if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[2]) then return 0 end
redis.call('ZADD',KEYS[1],now,ARGV[3])
redis.call('PEXPIRE',KEYS[1],ARGV[1])
return 1`;
export function limit(scope: string, max: number, ms = 60000): RequestHandler {
  return async (req, res, next) => {
    const key = "kb:" + scope + ":" + (req.authUser?.id ?? req.ip);
    try {
      let allowed = false;
      if (redis)
        allowed =
          (await redis.eval(script, 1, key, ms, max, randomUUID())) === 1;
      else {
        const times = (local.get(key) || []).filter((t) => t > Date.now() - ms);
        if (times.length < max) {
          times.push(Date.now());
          local.set(key, times);
          allowed = true;
        }
      }
      if (!allowed) {
        res
          .set("Retry-After", String(Math.ceil(ms / 1000)))
          .status(429)
          .json({ error: "Rate limit exceeded. Try again shortly." });
        return;
      }
    } catch {
      res.status(503).json({ error: "Rate limiter unavailable" });
      return;
    }
    next();
  };
}
