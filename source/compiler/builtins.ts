// The one table of built-in functions. Adding a built-in means adding one entry.
import type { Type } from "./ast.ts";
import type { Pos } from "./diagnostics.ts";
import type { Env } from "./env.ts";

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

// Console and conversions.
for (const type of ["int", "float", "boolean", "color"] as Type[]) {
  define(false, "print", [type]);
  define(false, "println", [type]);
}
define(false, "println", []);
define(false, "readInt", [], "int");
define(false, "readFloat", [], "float");
define(false, "int", ["float"], "int");
define(false, "int", ["int"], "int");
define(false, "float", ["int"], "float");
define(false, "float", ["float"], "float");
define(false, "color", ["float"], "color");
define(false, "color", ["float", "float", "float"], "color");
define(false, "color", ["float", "float", "float", "float"], "color");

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
