// Everything a built-in function may touch while a program runs.
import type { Painter } from "../runtime/painter.ts";
import type { Pos } from "./diagnostics.ts";

export interface Env {
  out(text: string): void;
  /** Lines waiting to be read by readInt() and readFloat(). */
  input: string[];
  painter: Painter;
}

export class RuntimeError extends Error {
  constructor(
    message: string,
    public pos: Pos,
  ) {
    super(message);
  }
}
