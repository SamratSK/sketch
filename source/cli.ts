// Command-line entry: bun run sketch <file.sk> [-O0] [flags]
import { readFileSync } from "node:fs";
import { renderDiagnostic, sourceLines } from "./compiler/diagnostics.ts";
import { compile } from "./compiler/pipeline.ts";
import { RuntimeError, Vm } from "./compiler/vm.ts";

export type Io = { out(text: string): void; err(text: string): void; stdin: string };

const USAGE = "usage: bun run sketch <file.sk>\n";

export function main(argv: string[], io: Io): number {
  const file = argv.find((a) => !a.startsWith("-"));
  if (!file) {
    io.err(USAGE);
    return 64;
  }
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    io.err(`cannot read '${file}'\n`);
    return 64;
  }

  const result = compile(source, { optimize: !argv.includes("-O0") });
  if (!result.code) {
    io.err(result.diagnostics.render(source));
    return 1;
  }

  const input = io.stdin.split(/\r?\n/).filter((line) => line.trim() !== "");
  const vm = new Vm(result.code, { out: io.out, input });
  try {
    vm.run("<init>");
  } catch (error) {
    if (!(error instanceof RuntimeError)) throw error;
    io.err(renderDiagnostic({ kind: "runtime", pos: error.pos, message: error.message }, sourceLines(source)));
    return 2;
  }
  return 0;
}

if (import.meta.main) {
  const stdin = process.stdin.isTTY ? "" : await Bun.stdin.text();
  process.exitCode = main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    stdin,
  });
}
