// Builds the static site into dist/.
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: ["source/web/main.ts", "source/web/worker.ts"],
  outdir: "dist",
  naming: "[name].[ext]",
  target: "browser",
  format: "esm",
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const name of ["index.html", "style.css", "assets", "fonts"]) {
  cpSync(`source/web/${name}`, `dist/${name}`, { recursive: true });
}
console.log(`built dist/ (${result.outputs.map((o) => `${Math.round(o.size / 1024)} KB`).join(", ")})`);
