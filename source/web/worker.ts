// Compiles and runs one sketch away from the page, so the page never freezes.
// The page ends a sketch by terminating this worker.
import { type Diagnostic, renderDiagnostic, sourceLines } from "../compiler/shared/diagnostics.ts";
import { createEnv, type Env } from "../compiler/vm/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { RuntimeError } from "../compiler/vm/vm.ts";
import { type Files, newFiles, type SavedFile } from "../runtime/files.ts";
import type { PImage } from "../runtime/image.ts";
import { Painter } from "../runtime/painter.ts";
import { type Sketch, start } from "../runtime/runner.ts";
import { defaultHost } from "../runtime/system.ts";
import { CanvasSurface, toImageData, toPixels } from "./canvas-surface.ts";
import { ConsoleBuffer } from "./console-buffer.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";

const worker = self as unknown as Worker;
const send = (message: FromWorker) => worker.postMessage(message);
const nextTick: (callback: () => void) => unknown =
  typeof requestAnimationFrame === "function" ? requestAnimationFrame : (callback) => setTimeout(callback, 16);

let handleEvent: (message: Extract<ToWorker, { type: "event" }>) => void = () => {};

worker.onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === "run") run(message, await load(message.files, message.source));
  else handleEvent(message);
};

async function decode(blob: Blob): Promise<PImage> {
  const bitmap = await createImageBitmap(blob);
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  const pixels = toPixels(context.getImageData(0, 0, bitmap.width, bitmap.height).data);
  return { width: bitmap.width, height: bitmap.height, pixels, version: 0 };
}

/** Reads the user's files before the program starts: loading cannot wait later. */
async function load(chosen: File[], source: string): Promise<Files> {
  const files = newFiles();
  const complain = (name: string) => send({ type: "output", text: `could not read "${name}"\n` });
  // A sample picture that comes with the site.
  if (source.includes('"leaf.webp"')) {
    try {
      files.images.set("leaf.webp", await decode(await (await fetch("./assets/leaf-left.webp")).blob()));
    } catch {
      complain("leaf.webp");
    }
  }
  for (const file of chosen) {
    try {
      if (file.type.startsWith("image/")) files.images.set(file.name, await decode(file));
      if (file.size <= 2_000_000) files.data.set(file.name, Array.from(new Uint8Array(await file.arrayBuffer())));
    } catch {
      complain(file.name);
    }
  }
  return files;
}

/** Turns something the program saved into a downloadable file for the page. */
async function deliver({ name, content }: SavedFile): Promise<void> {
  let blob: Blob;
  if (typeof content === "string") blob = new Blob([content], { type: "text/plain" });
  else if (Array.isArray(content)) blob = new Blob([new Uint8Array(content.map((b) => b & 255))]);
  else {
    const canvas = new OffscreenCanvas(content.width, content.height);
    canvas.getContext("2d")!.putImageData(toImageData(content.pixels, content.width, content.height), 0, 0);
    blob = await canvas.convertToBlob({ type: "image/png" });
  }
  send({ type: "saved", name, blob });
}

function run({ source, input, optimize, canvas, screen }: Extract<ToWorker, { type: "run" }>, files: Files): void {
  // A saved picture is copied at once, since the program may change it afterwards.
  files.onSave = (file) => void deliver(file);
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
      const diagnostic: Diagnostic | undefined =
        error instanceof RuntimeError ? { kind: "runtime", pos: error.pos, message: error.message } : undefined;
      const text = diagnostic
        ? renderDiagnostic(diagnostic, sourceLines(source))
        : `internal error: ${error instanceof Error ? error.message : String(error)}\n`;
      send({ type: "runtimeError", text, diagnostic });
      finish();
    }
  }

  let sketch: Sketch | undefined;
  let env: Env | undefined;
  guard(() => {
    const result = compile(source, { optimize });
    send({ type: "compiled", diagnostics: result.diagnostics.items });
    if (!result.code) return;
    env = createEnv({
      out: (text: string) => output.write(text),
      input: input.split(/\r?\n/).filter((line) => line.trim() !== ""),
      painter: new Painter(new CanvasSurface(canvas)),
      files,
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
        createSurface: () => new CanvasSurface(new OffscreenCanvas(1, 1)),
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
