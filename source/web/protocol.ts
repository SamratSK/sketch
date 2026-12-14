// The messages between the page and the worker that runs the compiler.
import type { Diagnostic } from "../compiler/shared/diagnostics.ts";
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
  | { type: "compiled"; diagnostics: Diagnostic[] }
  | { type: "output"; text: string }
  | { type: "runtimeError"; text: string; diagnostic?: Diagnostic } // none for an internal error
  | { type: "animating" }
  | { type: "waiting" } // for mouse or keyboard input
  | { type: "cursor"; name: string }
  | { type: "saved"; name: string; blob: Blob }
  | { type: "done" };
