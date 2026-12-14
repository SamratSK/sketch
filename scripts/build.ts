// Builds the static site into dist/. To serve it from a folder, such as a
// GitHub Pages project site, set BASE: BASE=/sketch/ bun run build
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: ["source/web/main.ts", "source/web/worker.ts", "node_modules/monaco-editor/esm/vs/editor/editor.worker.js"],
  outdir: "dist",
  naming: { entry: "[name].[ext]", chunk: "[name]-[hash].[ext]", asset: "[name]-[hash].[ext]" },
  target: "browser",
  format: "esm",
  splitting: true, // the editor is fetched only when the playground is opened
  minify: true,
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const name of ["index.html", "style.css", "assets", "fonts"]) {
  cpSync(`source/web/${name}`, `dist/${name}`, { recursive: true });
}

const base = process.env.BASE ?? "/";
const page = readFileSync("dist/index.html", "utf8").replace('<base href="/">', `<base href="${base}">`);
writeFileSync("dist/index.html", page);
writeFileSync("dist/404.html", page); // static hosts show this for the other routes

const size = result.outputs.reduce((n, o) => n + o.size, 0);
console.log(`built dist/ (${result.outputs.length} files, ${Math.round(size / 1024)} KB)`);
