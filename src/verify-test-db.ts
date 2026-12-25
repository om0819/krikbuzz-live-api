
import "dotenv/config";

if (process.env.NODE_ENV !== "test") {
  throw new Error("This script must run with NODE_ENV=test");
}

const { prisma } = await import("./lib/prisma.js");

try {
  const result = await prisma.$queryRaw<
    Array<{
      database_name: string;
      current_schema: string;
    }>
  >`
    SELECT
      current_database() AS database_name,
      current_schema() AS current_schema
  `;

  console.log("Test database connection successful.");
  console.log(result);
} finally {
  await prisma.$disconnect();
}
