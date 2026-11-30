// The one table of built-in functions. Adding a built-in means adding one entry.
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
define(true, "size", ["int", "int"]);
for (const name of ["background", "fill", "stroke"]) {
  define(true, name, ["float"]);
  define(true, name, ["float", "float", "float"]);
  define(true, name, ["color"]);
}
define(true, "fill", ["float", "float", "float", "float"]);
define(true, "stroke", ["float", "float", "float", "float"]);
define(true, "noFill", []);
define(true, "noStroke", []);
define(true, "strokeWeight", ["float"]);
define(true, "point", ["float", "float"]);
define(true, "line", ["float", "float", "float", "float"]);
define(true, "rect", ["float", "float", "float", "float"]);
define(true, "circle", ["float", "float", "float"]);
define(true, "ellipse", ["float", "float", "float", "float"]);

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
