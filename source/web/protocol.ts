// The messages between the page and the worker that runs the compiler.
import type { Phase } from "../compiler/dump.ts";
import type { InputEvent } from "../runtime/system.ts";

export type ToWorker =
  | {
      type: "run";
      source: string;
      input: string;
      optimize: boolean;
      canvas: OffscreenCanvas;
      screen: { width: number; height: number };
      files: File[]; // chosen by the user, for loadImage() and loadStrings()
    }
  | { type: "event"; event: InputEvent };

export type FromWorker =
  | { type: "compiled"; phases: Record<Phase, string>; errors: string }
  | { type: "output"; text: string }
  | { type: "runtimeError"; text: string }
  | { type: "animating" }
  | { type: "waiting" } // for mouse or keyboard input
  | { type: "cursor"; name: string }
  | { type: "saved"; name: string; blob: Blob }
  | { type: "done" };
