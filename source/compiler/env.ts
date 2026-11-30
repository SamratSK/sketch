// Everything a built-in function may touch while a program runs.
import type { Painter } from "../runtime/painter.ts";
import { Random } from "../runtime/random.ts";
import type { Pos } from "./diagnostics.ts";

export interface Env {
  out(text: string): void;
  /** Lines waiting to be read by readInt(), readFloat() and readString(). */
  input: string[];
  painter: Painter;
  random: Random;
}

export function createEnv(parts: Pick<Env, "out" | "painter"> & Partial<Env>): Env {
  return { input: [], random: new Random(), ...parts };
}

export class RuntimeError extends Error {
  constructor(
    message: string,
    public pos: Pos,
  ) {
    super(message);
  }
}
