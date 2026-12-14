// Strings: methods such as s.length() and functions such as join() and nf().
import type { Pos } from "../shared/diagnostics.ts";
import { RuntimeError } from "../vm/env.ts";
import { define, method, group } from "./registry.ts";

group("String methods");

const flag = (b: boolean) => (b ? 1 : 0);

function need<T>(value: T | null, pos: Pos): T {
  if (value === null) throw new RuntimeError("a value here is null", pos);
  return value;
}

function checkRange(ok: boolean, what: string, pos: Pos): void {
  if (!ok) throw new RuntimeError(`${what} is out of range`, pos);
}

method("String", "length", [], "int", (_, [s]) => s.length);
method("String", "charAt", ["int"], "char", (_, [s, i], pos) => {
  checkRange(i >= 0 && i < s.length, `index ${i}`, pos);
  return s.charCodeAt(i);
});
method("String", "substring", ["int"], "String", (_, [s, a], pos) => {
  checkRange(a >= 0 && a <= s.length, `index ${a}`, pos);
  return s.substring(a);
});
method("String", "substring", ["int", "int"], "String", (_, [s, a, b], pos) => {
  checkRange(a >= 0 && b >= a && b <= s.length, `substring(${a}, ${b})`, pos);
  return s.substring(a, b);
});
for (const name of ["indexOf", "lastIndexOf"] as const) {
  method("String", name, ["String"], "int", (_, [s, t], pos) => s[name](need(t, pos)));
  method("String", name, ["char"], "int", (_, [s, c]) => s[name](String.fromCharCode(c)));
}
method("String", "indexOf", ["String", "int"], "int", (_, [s, t, from], pos) => s.indexOf(need(t, pos), from));
method("String", "equals", ["String"], "boolean", (_, [s, t]) => flag(s === t));
method("String", "equalsIgnoreCase", ["String"], "boolean", (_, [s, t]) => flag(s.toLowerCase() === t?.toLowerCase()));
method("String", "compareTo", ["String"], "int", (_, [s, t], pos) => (s < need(t, pos) ? -1 : s > t ? 1 : 0));
method("String", "contains", ["String"], "boolean", (_, [s, t], pos) => flag(s.includes(need(t, pos))));
method("String", "startsWith", ["String"], "boolean", (_, [s, t], pos) => flag(s.startsWith(need(t, pos))));
method("String", "endsWith", ["String"], "boolean", (_, [s, t], pos) => flag(s.endsWith(need(t, pos))));
method("String", "isEmpty", [], "boolean", (_, [s]) => flag(s.length === 0));
method("String", "toUpperCase", [], "String", (_, [s]) => s.toUpperCase());
method("String", "toLowerCase", [], "String", (_, [s]) => s.toLowerCase());
method("String", "trim", [], "String", (_, [s]) => s.trim());
method("String", "replace", ["String", "String"], "String", (_, [s, a, b], pos) =>
  s.replaceAll(need(a, pos), () => need(b, pos)),
);
method("String", "replace", ["char", "char"], "String", (_, [s, a, b]) =>
  s.replaceAll(String.fromCharCode(a), () => String.fromCharCode(b)),
);
method("String", "toCharArray", [], "char[]", (_, [s]) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i)));

// ---------- string functions ----------
group("String functions");

define("join", ["String[]", "String"], "String", (_, [list, sep], pos) => need<string[]>(list, pos).join(need(sep, pos)));
define("join", ["String[]", "char"], "String", (_, [list, c], pos) => need<string[]>(list, pos).join(String.fromCharCode(c)));
define("split", ["String", "String"], "String[]", (_, [s, sep], pos) => need<string>(s, pos).split(need<string>(sep, pos)));
define("split", ["String", "char"], "String[]", (_, [s, c], pos) => need<string>(s, pos).split(String.fromCharCode(c)));

function tokens(s: string, separators: string): string[] {
  const out: string[] = [""];
  for (const c of s) separators.includes(c) ? out.push("") : (out[out.length - 1] += c);
  return out.filter((t) => t !== "");
}
define("splitTokens", ["String"], "String[]", (_, [s], pos) => tokens(need(s, pos), " \t\n\r\f"));
define("splitTokens", ["String", "String"], "String[]", (_, [s, d], pos) => tokens(need(s, pos), need(d, pos)));
define("trim", ["String"], "String", (_, [s], pos) => need<string>(s, pos).trim());
define("trim", ["String[]"], "String[]", (_, [list], pos) => need<string[]>(list, pos).map((s) => s?.trim() ?? null));

function pattern(regex: string | null, flags: string, pos: Pos): RegExp {
  try {
    return new RegExp(need(regex, pos), flags);
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError(`'${regex}' is not a valid pattern`, pos);
  }
}
define("match", ["String", "String"], "String[]", (_, [s, r], pos) => {
  const found = need<string>(s, pos).match(pattern(r, "", pos));
  return found ? [...found].map((g) => g ?? null) : null;
});
define("matchAll", ["String", "String"], "String[][]", (_, [s, r], pos) => {
  const found = [...need<string>(s, pos).matchAll(pattern(r, "g", pos))];
  return found.length > 0 ? found.map((m) => [...m].map((g) => g ?? null)) : null;
});

// ---------- number formatting ----------

/** Formats with at least `left` digits before the point and `right` after it. */
function format(value: number, left: number, right: number | undefined, commas: boolean): string {
  if (!Number.isFinite(value)) return String(value);
  const places = right === undefined ? undefined : Math.max(0, Math.min(20, right));
  const text = places === undefined ? String(Math.abs(value)) : Math.abs(value).toFixed(places);
  let [whole, fraction] = text.split(".") as [string, string?];
  whole = whole.padStart(Math.min(Math.max(left, 0), 100), "0");
  if (commas) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (value < 0 ? "-" : "") + whole + (fraction ? "." + fraction : "");
}
const signed = (value: number, text: string, plus: string) => (value < 0 ? text : plus + text);

define("nf", ["int"], "String", (_, [v]) => String(v));
define("nf", ["int", "int"], "String", (_, [v, digits]) => format(v, digits, undefined, false));
define("nf", ["float"], "String", (_, [v]) => format(v, 0, 3, false));
define("nf", ["float", "int"], "String", (_, [v, right]) => format(v, 0, right, false));
define("nf", ["float", "int", "int"], "String", (_, [v, left, right]) => format(v, left, right, false));
define("nfc", ["int"], "String", (_, [v]) => format(v, 0, undefined, true));
define("nfc", ["float", "int"], "String", (_, [v, right]) => format(v, 0, right, true));
define("nfp", ["int", "int"], "String", (_, [v, d]) => signed(v, format(v, d, undefined, false), "+"));
define("nfp", ["float", "int", "int"], "String", (_, [v, l, r]) => signed(v, format(v, l, r, false), "+"));
define("nfs", ["int", "int"], "String", (_, [v, d]) => signed(v, format(v, d, undefined, false), " "));
define("nfs", ["float", "int", "int"], "String", (_, [v, l, r]) => signed(v, format(v, l, r, false), " "));
