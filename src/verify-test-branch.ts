import "dotenv/config";

if (process.env.NODE_ENV !== "test") {
  throw new Error("This script must run with NODE_ENV=test");
}

const { prisma } = await import("./lib/prisma.js");

try {
  const result = await prisma.$queryRaw<
    Array<{ branch_id: string | null }>
  >`
    SELECT current_setting('neon.branch_id', true) AS branch_id
  `;

  console.log("Connected Neon branch:", result[0]?.branch_id);
  console.log(
    "Expected test branch: br-winter-lake-birtncow",
  );
} finally {
  await prisma.$disconnect();
}