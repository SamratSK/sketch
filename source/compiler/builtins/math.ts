// Numbers: calculation, trigonometry, random values and constants.
import { RuntimeError } from "../vm/env.ts";
import { toInt } from "../shared/op.ts";
import type { Type } from "../shared/types.ts";
import { constant, define, group } from "./registry.ts";

group("Math");

const f = Math.fround;

constant("PI", "float", f(Math.PI));
constant("HALF_PI", "float", f(Math.PI / 2));
constant("QUARTER_PI", "float", f(Math.PI / 4));
constant("TWO_PI", "float", f(Math.PI * 2));
constant("TAU", "float", f(Math.PI * 2));

/** Defines a float function and its double form. */
function real(name: string, count: number, compute: (...n: number[]) => number): void {
  define(name, Array(count).fill("float"), "float", (_, args) => f(compute(...args)));
  define(name, Array(count).fill("double"), "double", (_, args) => compute(...args));
}

for (const name of ["sqrt", "exp", "log", "sin", "cos", "tan", "asin", "acos", "atan"] as const) {
  real(name, 1, Math[name]);
}
real("atan2", 2, Math.atan2);
real("pow", 2, Math.pow);
real("radians", 1, (d) => (d! * Math.PI) / 180);
real("degrees", 1, (r) => (r! * 180) / Math.PI);

define("abs", ["int"], "int", (_, [v]) => Math.abs(v) | 0);
real("abs", 1, Math.abs);
define("sq", ["int"], "int", (_, [v]) => Math.imul(v, v));
real("sq", 1, (v) => v! * v!);

for (const [name, round] of [["floor", Math.floor], ["ceil", Math.ceil], ["round", Math.round]] as const) {
  for (const type of ["float", "double"]) define(name, [type], "int", (_, [v]) => toInt(round(v)));
}

for (const [name, pick] of [["max", Math.max], ["min", Math.min]] as const) {
  for (const type of ["int", "float", "double"] as Type[]) {
    define(name, [type, type], type, (_, [a, b]) => pick(a, b));
    define(name, [type, type, type], type, (_, [a, b, c]) => pick(a, b, c));
    define(name, [`${type}[]`], type, (_, [list], pos) => {
      if (!list || list.length === 0) throw new RuntimeError(`${name}() needs an array with elements`, pos);
      return list.reduce((a: number, b: number) => pick(a, b));
    });
  }
}

for (const type of ["int", "float"] as Type[]) {
  define("constrain", [type, type, type], type, (_, [v, low, high]) => Math.min(Math.max(v, low), high));
}

define("dist", ["float", "float", "float", "float"], "float", (_, [a, b, c, d]) => f(Math.hypot(c - a, d - b)));
define("dist", Array(6).fill("float"), "float", (_, [a, b, c, d, e, g]) => f(Math.hypot(d - a, e - b, g - c)));
define("mag", ["float", "float"], "float", (_, args) => f(Math.hypot(...args)));
define("mag", ["float", "float", "float"], "float", (_, args) => f(Math.hypot(...args)));
real("lerp", 3, (a, b, t) => a! + (b! - a!) * t!);
real("map", 5, (v, a, b, c, d) => c! + ((v! - a!) / (b! - a!)) * (d! - c!));
real("norm", 3, (v, low, high) => (v! - low!) / (high! - low!));

// ---------- random values ----------
group("Random and noise");

/** Rounding to float must not reach the upper limit, which random() excludes. */
function between(unit: number, low: number, high: number): number {
  const value = f(low + unit * (high - low));
  return value === high && high !== low ? low : value;
}
define("random", ["float"], "float", (env, [high]) => between(env.random.next(), 0, high));
define("random", ["float", "float"], "float", (env, [low, high]) => between(env.random.next(), low, high));
define("randomSeed", ["int"], "void", (env, [seed]) => env.random.seed(seed));
define("randomGaussian", [], "float", (env) => f(env.random.gaussian()));
define("noise", ["float"], "float", (env, [x]) => f(env.random.noise(x)));
define("noise", ["float", "float"], "float", (env, [x, y]) => f(env.random.noise(x, y)));
define("noise", ["float", "float", "float"], "float", (env, [x, y, z]) => f(env.random.noise(x, y, z)));
define("noiseSeed", ["int"], "void", (env, [seed]) => env.random.noiseSeed(seed));
define("noiseDetail", ["int"], "void", (env, [octaves]) => env.random.noiseDetail(octaves));
define("noiseDetail", ["int", "float"], "void", (env, [octaves, falloff]) => env.random.noiseDetail(octaves, falloff));
