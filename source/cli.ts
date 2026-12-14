// Command-line entry. Run `bun run sketch` with no arguments for the usage.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { renderDiagnostic, sourceLines } from "./compiler/shared/diagnostics.ts";
import { dumps, type Phase } from "./compiler/dump.ts";
import { createEnv } from "./compiler/vm/env.ts";
import { compile } from "./compiler/pipeline.ts";
import { RuntimeError } from "./compiler/vm/vm.ts";
import { Painter } from "./runtime/painter.ts";
import { Recorder } from "./runtime/recorder.ts";
import { start } from "./runtime/runner.ts";

/** `stdin` is only called if the program reads input, so nothing waits needlessly. */
export type Io = { out(text: string): void; err(text: string): void; stdin(): string };

const USAGE = `usage: bun run sketch <file.sk> [flags]
  --tokens --ast --symbols --tac --opt --asm   print that phase
  --all          write every phase to outputs/<name>/
  --no-run       compile only
  -O0            do not optimize
  --frames N     number of draw() calls (default 1)
  --draw         print the drawing calls
`;

const PHASE_FLAGS: Record<string, Phase> = {
  "--tokens": "tokens", "--ast": "ast", "--symbols": "symbols", "--tac": "tac", "--opt": "optimized", "--asm": "asm",
};
const FLAGS = [...Object.keys(PHASE_FLAGS), "--all", "--no-run", "-O0", "--draw"];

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
  if (!file || args.some((a) => a !== file && !FLAGS.includes(a))) {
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
  const phases = dumps(result);
  for (const [flag, phase] of Object.entries(PHASE_FLAGS)) {
    if (args.includes(flag) && phases[phase]) io.out(`== ${phase} ==\n${phases[phase]}`);
  }
  if (args.includes("--all")) {
    const folder = join("outputs", basename(file, ".sk"));
    mkdirSync(folder, { recursive: true });
    // Stages that were not reached are written empty, so old results never linger.
    for (const [phase, text] of Object.entries(phases)) writeFileSync(join(folder, `${phase}.txt`), text);
  }
  if (!result.code) {
    io.err(result.diagnostics.render(source));
    return 1;
  }
  if (args.includes("--no-run")) return 0;

  const reads = result.code.functions.some((f) => f.code.some((i) => i.builtin?.name.startsWith("read")));
  const input = reads ? io.stdin().split(/\r?\n/).filter((line) => line.trim() !== "") : [];
  const recorder = new Recorder();
  try {
    const sketch = start(result.code, createEnv({ out: io.out, input, painter: new Painter(recorder) }));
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
