// Compiles and runs one sketch away from the page, so the page never freezes.
// The page ends a sketch by terminating this worker.
import { renderDiagnostic, sourceLines } from "../compiler/diagnostics.ts";
import { dumps } from "../compiler/dump.ts";
import { createEnv } from "../compiler/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { RuntimeError } from "../compiler/vm.ts";
import { Painter } from "../runtime/painter.ts";
import { start } from "../runtime/runner.ts";
import { CanvasSurface } from "./canvas-surface.ts";
import { ConsoleBuffer } from "./console-buffer.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";

const worker = self as unknown as Worker;
const send = (message: FromWorker) => worker.postMessage(message);
const nextFrame: (callback: () => void) => unknown =
  typeof requestAnimationFrame === "function" ? requestAnimationFrame : (callback) => setTimeout(callback, 16);

worker.onmessage = (event: MessageEvent<ToWorker>) => {
  const { source, input, optimize, canvas } = event.data;
  const output = new ConsoleBuffer((text) => send({ type: "output", text }), 4096, { interval: 50 });

  /** Runs a step of the sketch. Returns false if it failed. */
  function guard(step: () => void): boolean {
    try {
      step();
      output.flush();
      return true;
    } catch (error) {
      output.flush();
      const text =
        error instanceof RuntimeError
          ? renderDiagnostic({ kind: "runtime", pos: error.pos, message: error.message }, sourceLines(source))
          : `internal error: ${error instanceof Error ? error.message : String(error)}\n`;
      send({ type: "runtimeError", text });
      return false;
    }
  }

  let frame: (() => void) | undefined;
  const ok = guard(() => {
    const result = compile(source, { optimize });
    send({ type: "compiled", phases: dumps(result), errors: result.diagnostics.render(source) });
    if (!result.code) return;
    const env = createEnv({
      out: (text: string) => output.write(text),
      input: input.split(/\r?\n/).filter((line) => line.trim() !== ""),
      painter: new Painter(new CanvasSurface(canvas)),
    });
    frame = start(result.code, env).frame;
  });

  if (!ok || !frame) return send({ type: "done" });
  send({ type: "animating" });
  const draw = frame;
  const loop = () => {
    if (guard(draw)) nextFrame(loop);
    else send({ type: "done" });
  };
  nextFrame(loop);
};
