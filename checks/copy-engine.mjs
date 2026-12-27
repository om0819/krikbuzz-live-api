import { copyFileSync, readdirSync } from "node:fs";
for (const file of readdirSync("src/generated/prisma")) {
  if (/\.(node|dll|wasm)$/.test(file))
    copyFileSync(
      "src/generated/prisma/" + file,
      "dist/generated/prisma/" + file,
    );
}
