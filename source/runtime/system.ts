// The state a running sketch can ask about: mouse, keyboard, loop and clock.
import { Recorder } from "./recorder.ts";
import type { Surface } from "./surface.ts";

export type Mouse = { x: number; y: number; previousX: number; previousY: number; pressed: boolean; button: number };
export type Keyboard = { key: number; code: number; pressed: boolean; held: Set<string> };

export type Control = {
  looping: boolean;
  redraw: boolean;
  frameCount: number;
  frameRate: number; // wanted frames per second
  measuredRate: number;
};

/** What the surroundings provide. The defaults suit tests and the command line. */
export type Host = {
  now(): number; // milliseconds
  sleep(ms: number): void;
  cursor(name: string): void;
  focused: boolean;
  displayWidth: number;
  displayHeight: number;
  createSurface(): Surface; // for createGraphics()
};

export type InputEvent =
  | { type: "mousemove" | "mousedown" | "mouseup"; x: number; y: number; button: number } // button as in the browser
  | { type: "wheel"; amount: number }
  | { type: "keydown" | "keyup"; key: string }; // as in the browser: "a", "Enter", "ArrowUp"

export const newMouse = (): Mouse => ({ x: 0, y: 0, previousX: 0, previousY: 0, pressed: false, button: 0 });
export const newKeyboard = (): Keyboard => ({ key: 0, code: 0, pressed: false, held: new Set() });
export const newControl = (): Control => ({ looping: true, redraw: false, frameCount: 0, frameRate: 60, measuredRate: 60 });

export const defaultHost = (): Host => ({
  now: () => performance.now(),
  sleep: () => {},
  cursor: () => {},
  focused: true,
  displayWidth: 1920,
  displayHeight: 1080,
  createSurface: () => new Recorder(),
});

/** Browser key names to Processing's key (a character) and keyCode. */
export function keyValues(name: string): { key: number; code: number } {
  const special: Record<string, [number, number]> = {
    Enter: [10, 10], Tab: [9, 9], Backspace: [8, 8], Escape: [27, 27], Delete: [127, 127],
    ArrowLeft: [65535, 37], ArrowUp: [65535, 38], ArrowRight: [65535, 39], ArrowDown: [65535, 40],
    Shift: [65535, 16], Control: [65535, 17], Alt: [65535, 18],
  };
  const found = special[name];
  if (found) return { key: found[0], code: found[1] };
  if (name.length !== 1) return { key: 65535, code: 0 };
  return { key: name.charCodeAt(0), code: name.toUpperCase().charCodeAt(0) };
}
