import { setTimeout as delay } from "node:timers/promises";

export function dbCode(e: unknown) {
  const code = (e as { code?: string })?.code;
  if (code && /^P\d{4}$/.test(code)) return code;
  return "unknown";
}

// Only for idempotent operations. Prisma can lose the acknowledgement
// of a committed transaction when the TCP connection drops.
export async function retryDb<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const code = dbCode(error);
      const transient =
        ["P1001", "P1002", "P1017", "P2034"].includes(code) ||
        /server has closed the connection|connection reset|ECONNRESET|connection forcibly closed|10054/i.test(
          String(error),
        );
      if (!transient || attempt >= 2) throw error;
      const ms = 150 * 3 ** attempt + Math.floor(Math.random() * 60);
      console.warn("DB retry", { code, attempt: attempt + 1, ms });
      await delay(ms);
    }
  }
}

export function aiFailure(e: unknown) {
  const err = e as {
    status?: number;
    name?: string;
    headers?: { get?: (name: string) => string | null };
    error?: { error?: { code?: string } };
  };
  const status = typeof err?.status === "number" ? err.status : 0;
  const label = err?.error?.error?.code ?? err?.name ?? "unknown";
  const code = /^[a-zA-Z_]{1,48}$/.test(label) ? label : "unknown";
  const seconds = Number(err?.headers?.get?.("retry-after"));
  const cooldown =
    status === 429
      ? Math.max(30, Number.isFinite(seconds) ? Math.min(3600, seconds) : 30)
      : [400, 401, 403, 404].includes(status)
        ? 120
        : 10;
  return { status, code, cooldown };
}
