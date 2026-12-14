// The program being worked on, shared by the playground, the compiler page and
// both editors.
import type { Diagnostic } from "../compiler/shared/diagnostics.ts";
import { EXAMPLES } from "./examples.ts";

let source = EXAMPLES[0]!.source;
const listeners: ((source: string) => void)[] = [];
export const onSourceChange = (listener: (source: string) => void) => void listeners.push(listener);

export const program: {
  source: string;
  optimize: boolean;
  /** The error that stopped the last run, and the source that raised it. */
  runtime?: { source: string; diagnostic: Diagnostic };
} = {
  get source() {
    return source;
  },
  set source(next) {
    if (next === source) return;
    source = next;
    for (const listener of listeners) listener(source);
  },
  optimize: true,
};
