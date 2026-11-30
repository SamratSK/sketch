// The running program: mouse, keyboard, the draw loop and the clock.
import { ProgramExit, RuntimeError } from "../env.ts";
import { define, variable, group } from "./registry.ts";

group("Loop, mouse, keyboard and time");

const flag = (b: boolean) => (b ? 1 : 0);

variable("mouseX", "int", (env) => env.mouse.x);
variable("mouseY", "int", (env) => env.mouse.y);
variable("pmouseX", "int", (env) => env.mouse.previousX);
variable("pmouseY", "int", (env) => env.mouse.previousY);
variable("mousePressed", "boolean", (env) => flag(env.mouse.pressed));
variable("mouseButton", "int", (env) => env.mouse.button);
variable("key", "char", (env) => env.keyboard.key);
variable("keyCode", "int", (env) => env.keyboard.code);
variable("keyPressed", "boolean", (env) => flag(env.keyboard.pressed));

variable("frameCount", "int", (env) => env.control.frameCount);
variable("frameRate", "float", (env) => Math.fround(env.control.measuredRate));
variable("focused", "boolean", (env) => flag(env.host.focused));
variable("displayWidth", "int", (env) => env.host.displayWidth);
variable("displayHeight", "int", (env) => env.host.displayHeight);

define("noLoop", [], "void", (env) => void (env.control.looping = false), true);
define("loop", [], "void", (env) => void (env.control.looping = true), true);
define("redraw", [], "void", (env) => void (env.control.redraw = true), true);
define("exit", [], "void", () => {
  throw new ProgramExit();
});
define("frameRate", ["float"], "void", (env, [rate], pos) => {
  if (!(rate > 0)) throw new RuntimeError(`frameRate(${rate}) must be above 0`, pos);
  env.control.frameRate = rate;
}, true);
define("delay", ["int"], "void", (env, [ms]) => env.host.sleep(Math.max(0, Math.min(ms, 10_000))));

const CURSORS: Record<number, string> = { 0: "default", 1: "crosshair", 2: "text", 3: "wait", 12: "pointer", 13: "move" };
define("cursor", [], "void", (env) => env.host.cursor("default"), true);
define("cursor", ["int"], "void", (env, [kind]) => env.host.cursor(CURSORS[kind] ?? "default"), true);
define("noCursor", [], "void", (env) => env.host.cursor("none"), true);

define("millis", [], "int", (env) => Math.trunc(env.host.now() - env.started) | 0);
const clock: [string, (d: Date) => number][] = [
  ["year", (d) => d.getFullYear()], ["month", (d) => d.getMonth() + 1], ["day", (d) => d.getDate()],
  ["hour", (d) => d.getHours()], ["minute", (d) => d.getMinutes()], ["second", (d) => d.getSeconds()],
];
for (const [name, read] of clock) define(name, [], "int", () => read(new Date()));
