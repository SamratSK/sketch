// Everything a built-in function may touch while a program runs.
import type { Painter } from "../../runtime/painter.ts";
import { type Files, newFiles } from "../../runtime/files.ts";
import { Random } from "../../runtime/random.ts";
import {
  type Control, defaultHost, type Host, type Keyboard, type Mouse, newControl, newKeyboard, newMouse,
} from "../../runtime/system.ts";
import type { Pos } from "../shared/diagnostics.ts";

export interface Env {
  out(text: string): void;
  /** Lines waiting to be read by readInt(), readFloat() and readString(). */
  input: string[];
  painter: Painter;
  random: Random;
  mouse: Mouse;
  keyboard: Keyboard;
  control: Control;
  host: Host;
  started: number; // host.now() when the program began
  files: Files;
}

export function createEnv(parts: Pick<Env, "out" | "painter"> & Partial<Env>): Env {
  const host = parts.host ?? defaultHost();
  return {
    input: [], random: new Random(), mouse: newMouse(), keyboard: newKeyboard(), control: newControl(),
    host, started: host.now(), files: newFiles(), ...parts,
  };
}

export class RuntimeError extends Error {
  constructor(
    message: string,
    public pos: Pos,
  ) {
    super(message);
  }
}

/** Thrown by exit() to leave the program. */
export class ProgramExit extends Error {}
