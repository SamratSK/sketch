// The one table of built-in functions. Adding a built-in means adding one entry.
//
// A parameter type may be generic: T, K and V stand for any one type (the same
// everywhere in that signature) and "any" accepts every value. Methods of a
// built-in type are named "String.length", with the object as first parameter.
import type { Pos } from "../shared/diagnostics.ts";
import type { Env } from "../vm/env.ts";
import { RuntimeError } from "../vm/env.ts";
import { conversionCost, elementOf, isArray, splitGeneric, type Type } from "../shared/types.ts";

export type Impl = (env: Env, args: any[], pos: Pos, fn: Builtin) => any;
export type Builtin = { name: string; params: Type[]; result: Type; graphics: boolean; impl: Impl; group?: string };

let currentGroup = "";
/** Names the reference section that the following definitions belong to. */
export const group = (name: string) => void (currentGroup = name);

const table = new Map<string, Builtin[]>();

/** Read-only values of a built-in type, such as image.width. Keyed "PImage.width". */
export const properties = new Map<string, Builtin>();

export function property(receiver: Type, name: string, type: Type, read: (object: any) => unknown): void {
  const full = `${receiver}.${name}`;
  properties.set(full, {
    name: full, params: [receiver], result: type, graphics: false,
    impl: (_, [object], pos) => {
      if (object === null) throw new RuntimeError(`cannot read '${name}' of null`, pos);
      return read(object);
    },
  });
}

/** Names like `PI` that stand for a fixed value. */
export const constants = new Map<string, { type: Type; value: number }>();
/** Names like `width` that are read like variables but come from the system. */
export const variables = new Map<string, Builtin>();

export function define(name: string, params: Type[], result: Type, impl: Impl, graphics = false): void {
  const list = table.get(name) ?? [];
  list.push({ name, params, result, graphics, impl, group: currentGroup });
  table.set(name, list);
}

/** A method of a built-in type. A null object is reported before `impl` runs. */
export function method(receiver: Type, name: string, params: Type[], result: Type, impl: Impl): void {
  const full = `${splitGeneric(receiver).base.replace(/^.*\[\]$/, "array")}.${name}`;
  define(full, [receiver, ...params], result, (env, args, pos, fn) => {
    if (args[0] === null) throw new RuntimeError(`cannot call ${name}() on null`, pos);
    return impl(env, args, pos, fn);
  });
}

export function constant(name: string, type: Type, value: number): void {
  constants.set(name, { type, value });
}

export function variable(name: string, type: Type, impl: (env: Env) => any, graphics = false): void {
  variables.set(name, { name, params: [], result: type, graphics, impl });
}

export function exists(name: string): boolean {
  return table.has(name);
}

/** Every built-in, for the reference on the web page. */
export function listBuiltins(): Builtin[] {
  return [...table.values()].flat();
}

export function signatures(name: string): string {
  const list = table.get(name) ?? [];
  const method = name.includes(".");
  return list.map((b) => `${name}(${b.params.slice(method ? 1 : 0).join(", ")})`).join(", ");
}

type Bindings = Map<string, Type>;
type Distance = (sub: Type, base: Type) => number;

/** The cost of passing `actual` for `pattern`, filling in generic names. */
function match(pattern: Type, actual: Type, bound: Bindings, distance: Distance): number {
  // An exact signature such as str(int[]) wins over a catch-all.
  if (pattern === "any") return actual === "void" ? Infinity : 0.5;
  if (pattern === "T" || pattern === "K" || pattern === "V") {
    const known = bound.get(pattern);
    if (known) return conversionCost(known, actual, distance);
    if (actual === "null" || actual === "void") return Infinity;
    bound.set(pattern, actual);
    return 0;
  }
  if (isArray(pattern) && /\b[TKV]\b/.test(pattern)) {
    return isArray(actual) ? match(elementOf(pattern), elementOf(actual), bound, distance) : Infinity;
  }
  const generic = splitGeneric(pattern);
  if (generic.args.length > 0 && /\b[TKV]\b/.test(pattern)) {
    const given = splitGeneric(actual);
    if (given.base !== generic.base || given.args.length !== generic.args.length) return Infinity;
    return generic.args.reduce((cost, arg, i) => cost + match(arg, given.args[i]!, bound, distance), 0);
  }
  return conversionCost(pattern, actual, distance);
}

/**
 * Picks the overload that needs the fewest conversions and fills in generic
 * types. The result's parameters are what the arguments must be converted to.
 */
export function resolve(name: string, args: Type[], distance: Distance = () => Infinity): Builtin | undefined {
  let best: Builtin | undefined;
  let bestCost = Infinity;
  for (const candidate of table.get(name) ?? []) {
    if (candidate.params.length !== args.length) continue;
    const bound: Bindings = new Map();
    let cost = 0;
    candidate.params.forEach((p, i) => (cost += match(p, args[i]!, bound, distance)));
    if (cost >= bestCost) continue;
    const fill = (t: Type) => t.replace(/\b[TKV]\b/g, (v) => bound.get(v) ?? v);
    const params = candidate.params.map((p, i) => (p === "any" ? args[i]! : fill(p)));
    best = { ...candidate, params, result: fill(candidate.result) };
    bestCost = cost;
  }
  return best;
}
