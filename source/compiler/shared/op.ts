// The operations of the intermediate code and the VM. The optimizer and the VM
// both call evalOp, so constant folding can never disagree with running.
// int, byte, char, boolean and color values are whole numbers; float values are
// 32-bit floats; double values are JavaScript numbers.
import { elementOf, isArray, splitGeneric, type Type } from "./types.ts";

/** A value while a program runs: a number, text, null or an object. */
export type Value = number | string | null | object;

export type Op =
  | "iadd" | "isub" | "imul" | "idiv" | "imod" | "ineg"
  | "iand" | "ior" | "ixor" | "inot" | "ishl" | "ishr" | "iushr"
  | "fadd" | "fsub" | "fmul" | "fdiv" | "fmod" | "fneg"
  | "dadd" | "dsub" | "dmul" | "ddiv" | "dmod" | "dneg"
  | "ilt" | "ile" | "igt" | "ige" | "ieq" | "ine"
  | "flt" | "fle" | "fgt" | "fge" | "feq" | "fne"
  | "not"
  | "i2f" | "f2i" | "d2f" | "i2b" | "i2c"
  | "sconcat" | "seq" | "sne" | "req" | "rne"
  | "i2s" | "f2s" | "d2s" | "b2s" | "c2s" | "k2s" | "r2s";

export const UNARY_OPS: Op[] = [
  "ineg", "inot", "fneg", "dneg", "not", "i2f", "f2i", "d2f", "i2b", "i2c", "i2s", "f2s", "d2s", "b2s", "c2s", "k2s", "r2s",
];

export class DivideByZero extends Error {
  constructor() {
    super("division by zero");
  }
}

const bool = (b: boolean) => (b ? 1 : 0);

export function toInt(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(-2147483648, Math.min(2147483647, Math.trunc(value))) | 0;
}

export function evalOp(op: Op, a: any, b?: any): any {
  switch (op) {
    case "iadd": return (a + b) | 0;
    case "isub": return (a - b) | 0;
    case "imul": return Math.imul(a, b);
    case "idiv":
      if (b === 0) throw new DivideByZero();
      return (a / b) | 0;
    case "imod":
      if (b === 0) throw new DivideByZero();
      return a % b | 0;
    case "ineg": return -a | 0;
    case "iand": return a & b;
    case "ior": return a | b;
    case "ixor": return a ^ b;
    case "inot": return ~a;
    case "ishl": return a << b;
    case "ishr": return a >> b;
    case "iushr": return (a >>> b) | 0;
    case "fadd": return Math.fround(a + b);
    case "fsub": return Math.fround(a - b);
    case "fmul": return Math.fround(a * b);
    case "fdiv": return Math.fround(a / b);
    case "fmod": return Math.fround(a % b);
    case "fneg":
    case "dneg": return -a;
    case "dadd": return a + b;
    case "dsub": return a - b;
    case "dmul": return a * b;
    case "ddiv": return a / b;
    case "dmod": return a % b;
    case "ilt":
    case "flt": return bool(a < b);
    case "ile":
    case "fle": return bool(a <= b);
    case "igt":
    case "fgt": return bool(a > b);
    case "ige":
    case "fge": return bool(a >= b);
    case "ieq":
    case "feq":
    case "seq":
    case "req": return bool(a === b);
    case "ine":
    case "fne":
    case "sne":
    case "rne": return bool(a !== b);
    case "not": return bool(a === 0);
    case "i2f":
    case "d2f": return Math.fround(a);
    case "f2i": return toInt(a);
    case "i2b": return (a << 24) >> 24;
    case "i2c": return a & 0xffff;
    case "sconcat": return a + b;
    case "i2s": return formatValue("int", a);
    case "f2s": return formatValue("float", a);
    case "d2s": return formatValue("double", a);
    case "b2s": return formatValue("boolean", a);
    case "c2s": return formatValue("char", a);
    case "k2s": return formatValue("color", a);
    case "r2s": return a ?? "null";
  }
}

/** The shortest text that reads back as the same 32-bit float. */
function formatFloat(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Object.is(value, -0)) return "-0.0";
  let text = String(value);
  for (let digits = 1; digits <= 9; digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) {
      text = String(short);
      break;
    }
  }
  return /[.e]/.test(text) ? text : text + ".0";
}

/** The text print() writes for a value of the given static type. */
export function formatValue(type: Type, value: any, depth = 0): string {
  switch (type) {
    case "float": return formatFloat(value);
    case "double": {
      if (!Number.isFinite(value)) return String(value);
      const text = Object.is(value, -0) ? "-0" : String(value);
      return /[.e]/.test(text) ? text : text + ".0";
    }
    case "boolean": return value ? "true" : "false";
    case "char": return String.fromCharCode(value);
    case "color": return "#" + (value >>> 0).toString(16).toUpperCase().padStart(8, "0");
    case "int":
    case "byte": return String(value);
  }
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return value;
  if (depth > 2) return "...";
  const { base, args } = splitGeneric(type);
  const list = (items: any[], t: Type) => {
    const shown = items.slice(0, 100).map((v) => formatValue(t, v, depth + 1));
    return `[${shown.join(", ")}${items.length > 100 ? ", ..." : ""}]`;
  };
  if (isArray(type)) return list(value, elementOf(type));
  if (base === "ArrayList") return list(value, args[0] ?? "?");
  if (base === "HashMap") {
    const entries = [...(value as Map<unknown, unknown>)].slice(0, 100);
    return `{${entries.map(([k, v]) => `${formatValue(args[0]!, k, depth + 1)}=${formatValue(args[1]!, v, depth + 1)}`).join(", ")}}`;
  }
  return type;
}
