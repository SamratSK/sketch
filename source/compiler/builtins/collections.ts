// Arrays, ArrayList (also IntList, FloatList, StringList) and HashMap
// (also IntDict, FloatDict, StringDict).
import type { Pos } from "../shared/diagnostics.ts";
import { RuntimeError } from "../vm/env.ts";
import { toInt } from "../shared/op.ts";
import { defaultValue, elementOf, splitGeneric, type Type } from "../shared/types.ts";
import { define, method, group } from "./registry.ts";

group("Array functions");

export const MAX_ELEMENTS = 10_000_000;
const flag = (b: boolean) => (b ? 1 : 0);

function array(value: unknown[] | null, pos: Pos): any[] {
  if (value === null) throw new RuntimeError("the array is null", pos);
  return value;
}

function checkRange(ok: boolean, what: string, pos: Pos): void {
  if (!ok) throw new RuntimeError(`${what} is out of range`, pos);
}

// ---------- array functions (all return a new array, except arrayCopy) ----------

define("append", ["T[]", "T"], "T[]", (_, [a, v], pos) => [...array(a, pos), v]);
define("shorten", ["T[]"], "T[]", (_, [a], pos) => array(a, pos).slice(0, -1));
define("reverse", ["T[]"], "T[]", (_, [a], pos) => array(a, pos).toReversed());
define("concat", ["T[]", "T[]"], "T[]", (_, [a, b], pos) => [...array(a, pos), ...array(b, pos)]);

function resize(list: any[], size: number, type: Type, pos: Pos): any[] {
  checkRange(size >= 0 && size <= MAX_ELEMENTS, `size ${size}`, pos);
  return Array.from({ length: size }, (_, i) => (i < list.length ? list[i] : defaultValue(type)));
}
define("expand", ["T[]"], "T[]", (_, [a], pos, fn) =>
  resize(array(a, pos), Math.max(1, a.length * 2), elementOf(fn.params[0]!), pos),
);
define("expand", ["T[]", "int"], "T[]", (_, [a, n], pos, fn) => resize(array(a, pos), n, elementOf(fn.params[0]!), pos));

for (const type of ["int", "float", "double", "byte", "char"]) {
  define("sort", [`${type}[]`], `${type}[]`, (_, [a], pos) => array(a, pos).toSorted((x, y) => x - y));
}
define("sort", ["String[]"], "String[]", (_, [a], pos) => array(a, pos).toSorted());

define("splice", ["T[]", "T", "int"], "T[]", (_, [a, v, i], pos) => {
  checkRange(i >= 0 && i <= array(a, pos).length, `index ${i}`, pos);
  return a.toSpliced(i, 0, v);
});
define("splice", ["T[]", "T[]", "int"], "T[]", (_, [a, b, i], pos) => {
  checkRange(i >= 0 && i <= array(a, pos).length, `index ${i}`, pos);
  return a.toSpliced(i, 0, ...array(b, pos));
});
function subset(list: any[], start: number, count: number, pos: Pos): any[] {
  checkRange(start >= 0 && count >= 0 && start + count <= list.length, `subset(${start}, ${count})`, pos);
  return list.slice(start, start + count);
}
define("subset", ["T[]", "int"], "T[]", (_, [a, s], pos) => subset(array(a, pos), s, a.length - s, pos));
define("subset", ["T[]", "int", "int"], "T[]", (_, [a, s, n], pos) => subset(array(a, pos), s, n, pos));

function copy(from: any[], at: number, to: any[], dest: number, count: number, pos: Pos): void {
  checkRange(at >= 0 && dest >= 0 && count >= 0 && at + count <= from.length && dest + count <= to.length, "arrayCopy", pos);
  const part = from.slice(at, at + count);
  for (let i = 0; i < count; i++) to[dest + i] = part[i];
}
define("arrayCopy", ["T[]", "T[]"], "void", (_, [a, b], pos) =>
  copy(array(a, pos), 0, array(b, pos), 0, a.length, pos),
);
define("arrayCopy", ["T[]", "T[]", "int"], "void", (_, [a, b, n], pos) =>
  copy(array(a, pos), 0, array(b, pos), 0, n, pos),
);
define("arrayCopy", ["T[]", "int", "T[]", "int", "int"], "void", (_, [a, i, b, j, n], pos) =>
  copy(array(a, pos), i, array(b, pos), j, n, pos),
);

method("T[]", "length", [], "int", (_, [a]) => a.length); // what `a.length` calls

// ---------- lists ----------
group("Lists");

const LIST = "ArrayList<T>";

function item(list: any[], i: number, pos: Pos): number {
  checkRange(i >= 0 && i < list.length, `index ${i} (size ${list.length})`, pos);
  return i;
}

function grow(list: any[], pos: Pos): void {
  if (list.length >= MAX_ELEMENTS) throw new RuntimeError("the list is too large", pos);
}

for (const name of ["add", "append"]) {
  method(LIST, name, ["T"], "void", (_, [l, v], pos) => (grow(l, pos), void l.push(v)));
}
method(LIST, "add", ["int", "T"], "void", (_, [l, i, v], pos) => {
  grow(l, pos);
  checkRange(i >= 0 && i <= l.length, `index ${i} (size ${l.length})`, pos);
  l.splice(i, 0, v);
});
method(LIST, "get", ["int"], "T", (_, [l, i], pos) => l[item(l, i, pos)]);
method(LIST, "set", ["int", "T"], "void", (_, [l, i, v], pos) => void (l[item(l, i, pos)] = v));
method(LIST, "remove", ["int"], "T", (_, [l, i], pos) => l.splice(item(l, i, pos), 1)[0]);
method(LIST, "size", [], "int", (_, [l]) => l.length);
method(LIST, "isEmpty", [], "boolean", (_, [l]) => flag(l.length === 0));
method(LIST, "clear", [], "void", (_, [l]) => void (l.length = 0));
for (const name of ["contains", "hasValue"]) method(LIST, name, ["T"], "boolean", (_, [l, v]) => flag(l.includes(v)));
method(LIST, "indexOf", ["T"], "int", (_, [l, v]) => l.indexOf(v));
method(LIST, "reverse", [], "void", (_, [l]) => void l.reverse());
method(LIST, "shuffle", [], "void", (env, [l]) => {
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(env.random.next() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
});
method(LIST, "array", [], "T[]", (_, [l]) => l.slice());

for (const type of ["int", "float", "double", "String"]) {
  const list = `ArrayList<${type}>`;
  const order = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);
  method(list, "sort", [], "void", (_, [l]) => void l.sort(order));
  method(list, "sortReverse", [], "void", (_, [l]) => void l.sort((a: any, b: any) => order(b, a)));
  if (type === "String") continue;
  for (const [name, pick] of [["max", Math.max], ["min", Math.min]] as const) {
    method(list, name, [], type, (_, [l], pos) => {
      item(l, 0, pos);
      return l.reduce((a: number, b: number) => pick(a, b));
    });
  }
  method(list, "sum", [], type, (_, [l]) => {
    const total = l.reduce((a: number, b: number) => a + b, 0);
    return type === "int" ? total | 0 : type === "float" ? Math.fround(total) : total;
  });
  method(list, "increment", ["int"], "void", (_, [l, i], pos) => {
    item(l, i, pos);
    l[i] = type === "int" ? (l[i] + 1) | 0 : l[i] + 1;
  });
}

// ---------- maps ----------
group("Maps");

const MAP = "HashMap<K,V>";

for (const name of ["put", "set"]) method(MAP, name, ["K", "V"], "void", (_, [m, k, v]) => void m.set(k, v));
method(MAP, "get", ["K"], "V", (_, [m, k], pos, fn) => {
  if (m.has(k)) return m.get(k);
  // A missing object is null, but there is no "null" number.
  if (defaultValue(splitGeneric(fn.params[0]!).args[1]!) === null) return null;
  throw new RuntimeError(`there is no key '${k}'`, pos);
});
for (const name of ["containsKey", "hasKey"]) method(MAP, name, ["K"], "boolean", (_, [m, k]) => flag(m.has(k)));
method(MAP, "remove", ["K"], "void", (_, [m, k]) => void m.delete(k));
method(MAP, "size", [], "int", (_, [m]) => m.size);
method(MAP, "isEmpty", [], "boolean", (_, [m]) => flag(m.size === 0));
method(MAP, "clear", [], "void", (_, [m]) => void m.clear());
for (const name of ["keySet", "keyArray"]) method(MAP, name, [], "K[]", (_, [m]) => [...m.keys()]);
for (const name of ["values", "valueArray"]) method(MAP, name, [], "V[]", (_, [m]) => [...m.values()]);
for (const type of ["int", "float"]) {
  const keep = (v: number) => (type === "int" ? toInt(v) : Math.fround(v));
  const change = (name: string, params: Type[], delta: (args: any[]) => number) =>
    method(`HashMap<K,${type}>`, name, params, "void", (_, args) => {
      const [m, k] = args;
      m.set(k, keep((m.get(k) ?? 0) + delta(args)));
    });
  change("add", ["K", type], (args) => args[2]);
  change("sub", ["K", type], (args) => -args[2]);
  change("increment", ["K"], () => 1);
}
