// Three-address code: the intermediate representation.
import type { Type } from "./ast.ts";
import type { Builtin } from "./builtins.ts";
import type { Pos } from "./diagnostics.ts";
import { formatValue, type Op } from "./op.ts";

export type Operand =
  | { kind: "const"; type: Type; value: number }
  | { kind: "var"; slot: number; name: string }
  | { kind: "temp"; id: number };

export type Instr =
  | { kind: "copy"; dst: Operand; src: Operand }
  | { kind: "bin"; dst: Operand; op: Op; a: Operand; b: Operand; pos: Pos }
  | { kind: "un"; dst: Operand; op: Op; a: Operand }
  | { kind: "label"; name: string }
  | { kind: "jump"; label: string }
  | { kind: "ifFalse"; cond: Operand; label: string }
  | { kind: "param"; value: Operand }
  | { kind: "call"; dst?: Operand; fn: Builtin; pos: Pos }
  | { kind: "ret" };

export type TacFunction = { name: string; code: Instr[] };
export type TacProgram = { functions: TacFunction[]; slotCount: number };

const OP_TEXT: Partial<Record<Op, string>> = {
  iadd: "+", isub: "-", imul: "*", idiv: "/", imod: "%",
  fadd: "+", fsub: "-", fmul: "*", fdiv: "/", fmod: "%",
  ilt: "<", ile: "<=", igt: ">", ige: ">=", ieq: "==", ine: "!=",
  flt: "<", fle: "<=", fgt: ">", fge: ">=", feq: "==", fne: "!=",
  ineg: "-", fneg: "-", not: "!",
};

export function formatOperand(o: Operand): string {
  if (o.kind === "const") return formatValue(o.type, o.value);
  return o.kind === "var" ? o.name : `t${o.id}`;
}

export function formatInstr(i: Instr): string {
  const f = formatOperand;
  switch (i.kind) {
    case "copy": return `${f(i.dst)} = ${f(i.src)}`;
    case "bin": return `${f(i.dst)} = ${f(i.a)} ${OP_TEXT[i.op]} ${f(i.b)}`;
    case "un": return `${f(i.dst)} = ${OP_TEXT[i.op] ?? i.op + " "}${f(i.a)}`;
    case "label": return `${i.name}:`;
    case "jump": return `goto ${i.label}`;
    case "ifFalse": return `ifFalse ${f(i.cond)} goto ${i.label}`;
    case "param": return `param ${f(i.value)}`;
    case "call": {
      const call = `call ${i.fn.name}, ${i.fn.params.length}`;
      return i.dst ? `${f(i.dst)} = ${call}` : call;
    }
    case "ret": return "ret";
  }
}

export function printTac(fn: TacFunction): string {
  return fn.code.map(formatInstr).join("\n") + "\n";
}
