// The order a sketch runs in: top level, then setup() once, then draw() per
// frame, with mouse and keyboard callbacks in between.
import type { CodeProgram } from "../compiler/codegen/code.ts";
import { type Env, ProgramExit } from "../compiler/vm/env.ts";
import { Vm } from "../compiler/vm/vm.ts";
import { type InputEvent, keyValues } from "./system.ts";

const CALLBACK_NAMES = [
  "mousePressed", "mouseReleased", "mouseClicked", "mouseMoved", "mouseDragged", "mouseWheel",
  "keyPressed", "keyReleased", "keyTyped",
];

export type Sketch = {
  /** Draws one frame (unless noLoop() paused it); undefined if there is no draw(). */
  frame: (() => void) | undefined;
  event: (e: InputEvent) => void;
  interactive: boolean; // has mouse or keyboard callbacks
  finished: () => boolean; // exit() was called
};

export function start(code: CodeProgram, env: Env): Sketch {
  const vm = new Vm(code, env);
  let finished = false;
  let dragged = false;
  let seenMouse = false;
  let lastFrame: number | undefined;

  /** Runs something unless the program has called exit(). */
  function guard(step: () => void): void {
    if (finished) return;
    try {
      step();
    } catch (error) {
      if (!(error instanceof ProgramExit)) throw error;
      finished = true;
    }
  }
  const call = (name: string, ...args: number[]) => vm.run(name, args);

  guard(() => {
    call("<init>");
    call("setup");
  });

  function draw(): void {
    const { control, mouse, painter } = env;
    if (!control.looping && !control.redraw && control.frameCount > 0) return;
    control.redraw = false;
    const now = env.host.now();
    if (lastFrame !== undefined && now > lastFrame) {
      control.measuredRate = control.measuredRate * 0.9 + (1000 / (now - lastFrame)) * 0.1;
    }
    lastFrame = now;
    control.frameCount++;
    painter.beginFrame();
    call("draw");
    mouse.previousX = mouse.x;
    mouse.previousY = mouse.y;
  }

  function handle(e: InputEvent): void {
    const { mouse, keyboard } = env;
    if (e.type === "wheel") {
      const wheel = code.functions.find((f) => f.name === "mouseWheel");
      return call("mouseWheel", ...(wheel?.params ? [e.amount] : []));
    }
    if ("key" in e) {
      const values = keyValues(e.key);
      keyboard.key = values.key;
      keyboard.code = values.code;
      if (e.type === "keydown") {
        keyboard.held.add(e.key);
        keyboard.pressed = true;
        call("keyPressed");
        if (values.key !== 65535) call("keyTyped");
      } else {
        keyboard.held.delete(e.key);
        keyboard.pressed = keyboard.held.size > 0;
        call("keyReleased");
      }
      return;
    }
    const moved = Math.trunc(e.x) !== mouse.x || Math.trunc(e.y) !== mouse.y;
    // Between frames pmouseX is where the mouse was before this event.
    if (!vm.has("draw")) [mouse.previousX, mouse.previousY] = [mouse.x, mouse.y];
    mouse.x = Math.trunc(e.x);
    mouse.y = Math.trunc(e.y);
    // As in Processing, the first position also counts as the previous one.
    if (!seenMouse) [mouse.previousX, mouse.previousY] = [mouse.x, mouse.y];
    seenMouse = true;
    if (e.type === "mousemove") {
      if (!moved) return;
      if (mouse.pressed) dragged = true;
      return call(mouse.pressed ? "mouseDragged" : "mouseMoved");
    }
    mouse.button = e.button === 2 ? 39 : e.button === 1 ? 3 : 37; // RIGHT, CENTER, LEFT
    mouse.pressed = e.type === "mousedown";
    if (mouse.pressed) {
      dragged = false;
      return call("mousePressed");
    }
    call("mouseReleased");
    if (!dragged) call("mouseClicked");
  }

  return {
    frame: vm.has("draw") ? () => guard(draw) : undefined,
    event: (e) => guard(() => handle(e)),
    interactive: CALLBACK_NAMES.some((name) => vm.has(name)),
    finished: () => finished,
  };
}
