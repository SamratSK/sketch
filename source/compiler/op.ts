// The operations of the intermediate code and the VM. The optimizer and the VM
// both call evalOp, so constant folding can never disagree with running.
// int, boolean and color values are 32-bit integers; float values are 32-bit floats.
import type { Type } from "./ast.ts";

export type Op =
  | "iadd" | "isub" | "imul" | "idiv" | "imod" | "ineg"
  | "fadd" | "fsub" | "fmul" | "fdiv" | "fmod" | "fneg"
  | "ilt" | "ile" | "igt" | "ige" | "ieq" | "ine"
  | "flt" | "fle" | "fgt" | "fge" | "feq" | "fne"
  | "not" | "i2f" | "f2i";

export const UNARY_OPS: Op[] = ["ineg", "fneg", "not", "i2f", "f2i"];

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

export function evalOp(op: Op, a: number, b = 0): number {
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
    case "fadd": return Math.fround(a + b);
    case "fsub": return Math.fround(a - b);
    case "fmul": return Math.fround(a * b);
    case "fdiv": return Math.fround(a / b);
    case "fmod": return Math.fround(a % b);
    case "fneg": return -a;
    case "ilt":
    case "flt": return bool(a < b);
    case "ile":
    case "fle": return bool(a <= b);
    case "igt":
    case "fgt": return bool(a > b);
    case "ige":
    case "fge": return bool(a >= b);
    case "ieq":
    case "feq": return bool(a === b);
    case "ine":
    case "fne": return bool(a !== b);
    case "not": return bool(a === 0);
    case "i2f": return Math.fround(a);
    case "f2i": return toInt(a);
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

export function formatValue(type: Type, value: number): string {
  if (type === "float") return formatFloat(value);
  if (type === "boolean") return value ? "true" : "false";
  if (type === "color") return "#" + (value >>> 0).toString(16).toUpperCase().padStart(8, "0");
  return String(value);
}
