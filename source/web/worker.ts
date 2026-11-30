// Compiles and runs one sketch away from the page, so the page never freezes.
// The page ends a sketch by terminating this worker.
import { renderDiagnostic, sourceLines } from "../compiler/diagnostics.ts";
import { dumps } from "../compiler/dump.ts";
import { createEnv, type Env } from "../compiler/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { RuntimeError } from "../compiler/vm.ts";
import { Painter } from "../runtime/painter.ts";
import { type Sketch, start } from "../runtime/runner.ts";
import { defaultHost } from "../runtime/system.ts";
import { CanvasSurface } from "./canvas-surface.ts";
import { ConsoleBuffer } from "./console-buffer.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";

const worker = self as unknown as Worker;
const send = (message: FromWorker) => worker.postMessage(message);
const nextTick: (callback: () => void) => unknown =
  typeof requestAnimationFrame === "function" ? requestAnimationFrame : (callback) => setTimeout(callback, 16);

let handleEvent: (message: Extract<ToWorker, { type: "event" }>) => void = () => {};

worker.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === "run") run(message);
  else handleEvent(message);
};

function run({ source, input, optimize, canvas, screen }: Extract<ToWorker, { type: "run" }>): void {
  const output = new ConsoleBuffer((text) => send({ type: "output", text }), 4096, { interval: 50 });
  let over = false;

  function finish(): void {
    over = true;
    output.flush();
    send({ type: "done" });
  }

  /** Runs a step of the program, reporting any error and ending the run. */
  function guard(step: () => void): void {
    if (over) return;
    try {
      step();
      output.flush();
    } catch (error) {
      output.flush();
      const text =
        error instanceof RuntimeError
          ? renderDiagnostic({ kind: "runtime", pos: error.pos, message: error.message }, sourceLines(source))
          : `internal error: ${error instanceof Error ? error.message : String(error)}\n`;
      send({ type: "runtimeError", text });
      finish();
    }
  }

  let sketch: Sketch | undefined;
  let env: Env | undefined;
  guard(() => {
    const result = compile(source, { optimize });
    send({ type: "compiled", phases: dumps(result), errors: result.diagnostics.render(source) });
    if (!result.code) return;
    env = createEnv({
      out: (text: string) => output.write(text),
      input: input.split(/\r?\n/).filter((line) => line.trim() !== ""),
      painter: new Painter(new CanvasSurface(canvas)),
      host: {
        ...defaultHost(),
        // delay() really waits; this thread has nothing else to do meanwhile.
        sleep: (ms) => {
          output.flush();
          const end = performance.now() + ms;
          while (performance.now() < end);
        },
        cursor: (name) => send({ type: "cursor", name }),
        displayWidth: screen.width,
        displayHeight: screen.height,
      },
    });
    sketch = start(result.code, env);
  });

  if (over) return;
  const draw = sketch?.frame;
  if (!sketch || sketch.finished() || (!draw && !sketch.interactive)) return finish();

  const running = sketch;
  handleEvent = ({ event }) =>
    guard(() => {
      running.event(event);
      if (running.finished()) finish();
    });

  if (!draw) return send({ type: "waiting" });
  send({ type: "animating" });
  let due = 0;
  const loop = (): void => {
    if (over) return;
    const now = performance.now();
    // Screen refreshes come about 60 times a second; frameRate() may ask for fewer.
    if (now >= due - 2) {
      const gap = 1000 / env!.control.frameRate;
      due = Math.max(due + gap, now + gap / 2);
      guard(() => {
        draw();
        if (running.finished()) finish();
      });
    }
    if (!over) nextTick(loop);
  };
  nextTick(loop);
}
