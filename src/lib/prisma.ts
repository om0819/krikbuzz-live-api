import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client.js";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const nodeEnv = process.env.NODE_ENV ?? "development";

// Select the database explicitly for each environment.
function getDatabaseUrl(): string {
  if (nodeEnv === "test") {
    const testUrl = process.env.TEST_DIRECT_URL;

    if (!testUrl) {
      throw new Error(
        "TEST_DIRECT_URL is required when NODE_ENV=test. Refusing to connect.",
      );
    }

    return testUrl;
  }

  if (nodeEnv === "development") {
    // Keep the direct URL for migrations. Pooling in development is opt-in.
    const developmentUrl =
      process.env.USE_POOLED_DATABASE === "true"
        ? process.env.DATABASE_URL
        : process.env.DIRECT_URL;

    if (!developmentUrl) {
      throw new Error("Missing selected development database URL.");
    }

    return developmentUrl;
  }

  if (nodeEnv === "production") {
    const productionUrl = process.env.DATABASE_URL;

    if (!productionUrl) {
      throw new Error("DATABASE_URL is required in production.");
    }

    return productionUrl;
  }

  throw new Error(`Unsupported NODE_ENV: ${nodeEnv}`);
}

const databaseUrl = getDatabaseUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: databaseUrl,
    log: nodeEnv === "development" ? ["warn", "error"] : ["error"],
  });

if (nodeEnv !== "production") {
  globalForPrisma.prisma = prisma;
}
