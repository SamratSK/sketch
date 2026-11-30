// Printing, input, conversions and colour values.
import type { Pos } from "../diagnostics.ts";
import { type Env, RuntimeError } from "../env.ts";
import { formatValue, toInt } from "../op.ts";
import { elementOf, type Type } from "../types.ts";
import { define } from "./registry.ts";

export const channel = (v: number) => Math.max(0, Math.min(255, toInt(v)));

/** Packs channels into a signed 32-bit ARGB value. */
export function packColor(r: number, g: number, b: number, a = 255): number {
  return (channel(a) << 24) | (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

// ---------- printing ----------

define("print", ["any"], "void", (env, [v], _, fn) => env.out(formatValue(fn.params[0]!, v)));
define("println", ["any"], "void", (env, [v], _, fn) => env.out(formatValue(fn.params[0]!, v) + "\n"));
define("println", [], "void", (env) => env.out("\n"));
define("printArray", ["T[]"], "void", (env, [list], _, fn) => {
  const type = elementOf(fn.params[0]!);
  if (list === null) return env.out("null\n");
  env.out((list as unknown[]).map((v, i) => `[${i}] ${formatValue(type, v)}\n`).join(""));
});

// ---------- input ----------

function nextLine(env: Env, pos: Pos, what: string): string {
  const line = env.input.shift();
  if (line === undefined) throw new RuntimeError(`no more input to read ${what}`, pos);
  return line;
}

function readNumber(env: Env, pos: Pos, what: string, pattern: RegExp): number {
  const text = nextLine(env, pos, what).trim();
  if (!pattern.test(text)) throw new RuntimeError(`'${text}' is not ${what}`, pos);
  return Number(text);
}

define("readInt", [], "int", (env, _, pos) => {
  const value = readNumber(env, pos, "a whole number", /^[+-]?\d+$/);
  if (value < -2147483648 || value > 2147483647) throw new RuntimeError(`${value} does not fit in an int`, pos);
  return value | 0;
});
define("readFloat", [], "float", (env, _, pos) =>
  Math.fround(readNumber(env, pos, "a number", /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/)),
);
define("readString", [], "String", (env, _, pos) => nextLine(env, pos, "text"));

// ---------- conversions ----------
// Conversions between numbers, such as int(2.5), are operations, not built-ins.

/** Like Processing, text that is not a number gives 0 (int) or NaN (float). */
const parseWhole = (s: string | null) => (/^\s*[+-]?\d+(\.\d*)?\s*$/.test(s ?? "") ? toInt(Number(s)) : 0);
const parseReal = (s: string | null) => (s === null || s.trim() === "" ? NaN : Number(s));

define("int", ["String"], "int", (_, [s]) => parseWhole(s));
define("int", ["String[]"], "int[]", (_, [list]) => list.map(parseWhole));
define("float", ["String"], "float", (_, [s]) => Math.fround(parseReal(s)));
define("float", ["String[]"], "float[]", (_, [list]) => list.map((s: string) => Math.fround(parseReal(s))));
define("double", ["String"], "double", (_, [s]) => parseReal(s));
define("boolean", ["String"], "boolean", (_, [s]) => (String(s).toLowerCase() === "true" ? 1 : 0));
define("boolean", ["int"], "boolean", (_, [v]) => (v !== 0 ? 1 : 0));
define("str", ["any"], "String", (_, [v], __, fn) => formatValue(fn.params[0]!, v));
for (const type of ["int", "float", "double", "boolean", "char", "byte"] as Type[]) {
  define("str", [`${type}[]`], "String[]", (_, [list]) => list.map((v: unknown) => formatValue(type, v)));
}

function radixText(value: number, radix: number, digits: number): string {
  const text = (value >>> 0).toString(radix).toUpperCase().padStart(digits, "0");
  return digits > 0 ? text.slice(-digits) : text;
}
define("hex", ["int"], "String", (_, [v]) => radixText(v, 16, 8));
define("hex", ["int", "int"], "String", (_, [v, d]) => radixText(v, 16, Math.min(32, d)));
define("hex", ["color"], "String", (_, [v]) => radixText(v, 16, 8));
define("hex", ["byte"], "String", (_, [v]) => radixText(v & 255, 16, 2));
define("hex", ["char"], "String", (_, [v]) => radixText(v, 16, 4));
define("binary", ["int"], "String", (_, [v]) => radixText(v, 2, 32));
define("binary", ["int", "int"], "String", (_, [v, d]) => radixText(v, 2, Math.min(32, d)));
define("binary", ["byte"], "String", (_, [v]) => radixText(v & 255, 2, 8));
define("binary", ["char"], "String", (_, [v]) => radixText(v, 2, 16));
define("binary", ["color"], "String", (_, [v]) => radixText(v, 2, 32));

function parseRadix(text: string | null, radix: number, pos: Pos): number {
  const pattern = radix === 16 ? /^[0-9a-fA-F]{1,8}$/ : /^[01]{1,32}$/;
  if (!pattern.test(text ?? "")) throw new RuntimeError(`'${text}' is not a base ${radix} number`, pos);
  return parseInt(text!, radix) | 0;
}
define("unhex", ["String"], "int", (_, [s], pos) => parseRadix(s, 16, pos));
define("unbinary", ["String"], "int", (_, [s], pos) => parseRadix(s, 2, pos));

// ---------- colour values ----------

define("color", ["float"], "color", (_, [v]) => packColor(v, v, v));
define("color", ["float", "float"], "color", (_, [v, a]) => packColor(v, v, v, a));
define("color", ["float", "float", "float"], "color", (_, [r, g, b]) => packColor(r, g, b));
define("color", ["float", "float", "float", "float"], "color", (_, [r, g, b, a]) => packColor(r, g, b, a));
define("color", ["color", "float"], "color", (_, [c, a]) => (c & 0x00ffffff) | (channel(a) << 24));
