

import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const migrationUrl =
  process.env.NODE_ENV === "test"
    ? env("TEST_DIRECT_URL")
    : env("DIRECT_URL");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  engine: "classic",
  datasource: {
    url: migrationUrl,
  },
});


