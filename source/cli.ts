// Command-line entry. Run `bun run sketch` with no arguments for the usage.
import { readFileSync } from "node:fs";
import { renderDiagnostic, sourceLines } from "./compiler/diagnostics.ts";
import { compile } from "./compiler/pipeline.ts";
import { RuntimeError } from "./compiler/vm.ts";
import { Painter } from "./runtime/painter.ts";
import { Recorder } from "./runtime/recorder.ts";
import { start } from "./runtime/runner.ts";

/** `stdin` is only called if the program reads input, so nothing waits needlessly. */
export type Io = { out(text: string): void; err(text: string): void; stdin(): string };

const USAGE = "usage: bun run sketch <file.sk> [-O0] [--frames N] [--draw]\n";

export function main(argv: string[], io: Io): number {
  const args = [...argv];
  let frames = 1;
  const flag = args.indexOf("--frames");
  if (flag >= 0) {
    frames = Number(args.splice(flag, 2)[1]);
    if (!Number.isInteger(frames) || frames < 0) {
      io.err(USAGE);
      return 64;
    }
  }
  const file = args.find((a) => !a.startsWith("-"));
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

  const result = compile(source, { optimize: !args.includes("-O0") });
  if (!result.code) {
    io.err(result.diagnostics.render(source));
    return 1;
  }

  const reads = result.code.functions.some((f) => f.code.some((i) => i.builtin?.name.startsWith("read")));
  const input = reads ? io.stdin().split(/\r?\n/).filter((line) => line.trim() !== "") : [];
  const recorder = new Recorder();
  try {
    const sketch = start(result.code, { out: io.out, input, painter: new Painter(recorder) });
    for (let i = 0; i < frames; i++) sketch.frame?.();
    if (args.includes("--draw")) io.out(recorder.log.map((l) => l + "\n").join(""));
  } catch (error) {
    if (!(error instanceof RuntimeError)) throw error;
    io.err(renderDiagnostic({ kind: "runtime", pos: error.pos, message: error.message }, sourceLines(source)));
    return 2;
  }
  return 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    stdin: () => (process.stdin.isTTY ? "" : readFileSync(0, "utf8")),
  });
}
