// The one table of built-in functions. Adding a built-in means adding one entry.
import type { Painter } from "../runtime/painter.ts";
import type { Type } from "./ast.ts";
import type { Pos } from "./diagnostics.ts";
import { type Env, RuntimeError } from "./env.ts";
import { formatValue, toInt } from "./op.ts";

export type Impl = (env: Env, args: number[], pos: Pos) => number;
export type Builtin = { name: string; params: Type[]; result: Type; graphics: boolean; impl: Impl };

const table = new Map<string, Builtin[]>();

const todo: Impl = () => {
  throw new Error("built-in not implemented");
};

function define(graphics: boolean, name: string, params: Type[], result: Type = "void", impl: Impl = todo): void {
  const list = table.get(name) ?? [];
  list.push({ name, params, result, graphics, impl });
  table.set(name, list);
}

const channel = (v: number) => Math.max(0, Math.min(255, toInt(v)));

/** Packs channels into a signed 32-bit ARGB value. */
export function packColor(r: number, g: number, b: number, a = 255): number {
  return (channel(a) << 24) | (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

function readLine(env: Env, pos: Pos, what: string, pattern: RegExp): number {
  const line = env.input.shift();
  if (line === undefined) throw new RuntimeError(`no more input to read ${what}`, pos);
  const text = line.trim();
  if (!pattern.test(text)) throw new RuntimeError(`'${text}' is not ${what}`, pos);
  return Number(text);
}

// Console and conversions.
for (const type of ["int", "float", "boolean", "color"] as Type[]) {
  define(false, "print", [type], "void", (env, [v]) => (env.out(formatValue(type, v!)), 0));
  define(false, "println", [type], "void", (env, [v]) => (env.out(formatValue(type, v!) + "\n"), 0));
}
define(false, "println", [], "void", (env) => (env.out("\n"), 0));
define(false, "readInt", [], "int", (env, _, pos) => {
  const value = readLine(env, pos, "a whole number", /^[+-]?\d+$/);
  if (value < -2147483648 || value > 2147483647) throw new RuntimeError(`${value} does not fit in an int`, pos);
  return value | 0;
});
define(false, "readFloat", [], "float", (env, _, pos) =>
  Math.fround(readLine(env, pos, "a number", /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/)),
);
// int() and float() become unary operations in TacGen, so they are never called.
define(false, "int", ["float"], "int");
define(false, "int", ["int"], "int");
define(false, "float", ["int"], "float");
define(false, "float", ["float"], "float");
define(false, "color", ["float"], "color", (_, [v]) => packColor(v!, v!, v!));
define(false, "color", ["float", "float", "float"], "color", (_, [r, g, b]) => packColor(r!, g!, b!));
define(false, "color", ["float", "float", "float", "float"], "color", (_, [r, g, b, a]) => packColor(r!, g!, b!, a!));

// Graphics.
function draws(name: string, params: Type[], run: (p: Painter, args: number[], pos: Pos) => void): void {
  define(true, name, params, "void", (env, args, pos) => (run(env.painter, args, pos), 0));
}

draws("size", ["int", "int"], (p, [w, h], pos) => {
  if (w! < 1 || h! < 1 || w! > 4096 || h! > 4096) {
    throw new RuntimeError(`size(${w}, ${h}) is outside 1 to 4096`, pos);
  }
  p.size(w!, h!);
});

// background, fill and stroke accept a gray level, red-green-blue or a colour.
for (const name of ["background", "fill", "stroke"] as const) {
  draws(name, ["float"], (p, [v]) => p[name](packColor(v!, v!, v!)));
  draws(name, ["float", "float", "float"], (p, [r, g, b]) => p[name](packColor(r!, g!, b!)));
  draws(name, ["color"], (p, [c]) => p[name](c!));
}
for (const name of ["fill", "stroke"] as const) {
  draws(name, ["float", "float", "float", "float"], (p, [r, g, b, a]) => p[name](packColor(r!, g!, b!, a!)));
}
draws("noFill", [], (p) => p.fill(null));
draws("noStroke", [], (p) => p.stroke(null));
draws("strokeWeight", ["float"], (p, [w], pos) => {
  if (!(w! >= 0)) throw new RuntimeError(`strokeWeight(${w}) must not be negative`, pos);
  p.strokeWeight(w!);
});
const FOUR: Type[] = ["float", "float", "float", "float"];
draws("point", ["float", "float"], (p, [x, y]) => p.point(x!, y!));
draws("line", FOUR, (p, [a, b, c, d]) => p.line(a!, b!, c!, d!));
draws("rect", FOUR, (p, [x, y, w, h]) => p.rect(x!, y!, w!, h!));
draws("circle", ["float", "float", "float"], (p, [x, y, d]) => p.ellipse(x!, y!, d!, d!));
draws("ellipse", FOUR, (p, [x, y, w, h]) => p.ellipse(x!, y!, w!, h!));

/** Every built-in, for the reference on the web page. */
export function listBuiltins(): Builtin[] {
  return [...table.values()].flat();
}

export function exists(name: string): boolean {
  return table.has(name);
}

/** Picks the overload that needs the fewest int -> float widenings. */
export function resolve(name: string, args: Type[]): Builtin | undefined {
  let best: Builtin | undefined;
  let bestCost = Infinity;
  for (const candidate of table.get(name) ?? []) {
    if (candidate.params.length !== args.length) continue;
    let cost = 0;
    candidate.params.forEach((param, i) => {
      if (param === args[i]) return;
      cost += param === "float" && args[i] === "int" ? 1 : Infinity;
    });
    if (cost < bestCost) [best, bestCost] = [candidate, cost];
  }
  return best;
}

export function signatures(name: string): string {
  return (table.get(name) ?? []).map((b) => `${name}(${b.params.join(", ")})`).join(", ");
}
