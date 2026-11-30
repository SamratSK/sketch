// The messages between the page and the worker that runs the compiler.
import type { Phase } from "../compiler/dump.ts";

export type ToWorker = {
  type: "run";
  source: string;
  input: string;
  optimize: boolean;
  canvas: OffscreenCanvas;
};

export type FromWorker =
  | { type: "compiled"; phases: Record<Phase, string>; errors: string }
  | { type: "output"; text: string }
  | { type: "runtimeError"; text: string }
  | { type: "animating" }
  | { type: "done" };
