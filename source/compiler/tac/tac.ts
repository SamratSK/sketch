// Three-address code: the intermediate representation.
import type { Builtin } from "../builtins/registry.ts";
import type { Pos } from "../shared/diagnostics.ts";
import { formatValue, type Op, type Value } from "../shared/op.ts";
import type { Type } from "../shared/types.ts";

export type Operand =
  | { kind: "const"; type: Type; value: Value }
  | { kind: "var"; slot: number; name: string; global: boolean }
  | { kind: "temp"; id: number }; // numbered from 1 in every function

export type Instr =
  | { kind: "copy"; dst: Operand; src: Operand }
  | { kind: "bin"; dst: Operand; op: Op; a: Operand; b: Operand; pos: Pos }
  | { kind: "un"; dst: Operand; op: Op; a: Operand }
  | { kind: "label"; name: string }
  | { kind: "jump"; label: string }
  | { kind: "ifFalse"; cond: Operand; label: string }
  | { kind: "param"; value: Operand }
  | { kind: "call"; dst?: Operand; fn: Builtin; pos: Pos } // a built-in
  | { kind: "invoke"; dst?: Operand; label: string; argc: number; returns: boolean; pos: Pos } // our own code
  | { kind: "virtual"; dst?: Operand; key: string; argc: number; returns: boolean; pos: Pos } // chosen by class
  | { kind: "aload"; dst: Operand; array: Operand; index: Operand; pos: Pos }
  | { kind: "astore"; array: Operand; index: Operand; value: Operand; pos: Pos }
  | { kind: "newarray"; dst: Operand; type: Type; sizes: Operand[]; pos: Pos }
  | { kind: "arraylit"; dst: Operand; elements: Operand[] }
  | { kind: "getfield"; dst: Operand; object: Operand; field: number; name: string; pos: Pos }
  | { kind: "putfield"; object: Operand; value: Operand; field: number; name: string; pos: Pos }
  | { kind: "new"; dst: Operand; className: string }
  | { kind: "ret"; value?: Operand };

export type TacFunction = {
  name: string;
  params: number; // including `this`
  locals: number; // slots for parameters and local variables
  temps: number;
  code: Instr[];
  library?: boolean;
};

export type ClassLayout = { name: string; fieldTypes: Type[]; vtable: Map<string, string> };

export type TacProgram = { functions: TacFunction[]; globals: Type[]; classes: ClassLayout[] };

const OP_TEXT: Partial<Record<Op, string>> = {
  iadd: "+", isub: "-", imul: "*", idiv: "/", imod: "%",
  fadd: "+", fsub: "-", fmul: "*", fdiv: "/", fmod: "%",
  dadd: "+", dsub: "-", dmul: "*", ddiv: "/", dmod: "%",
  iand: "&", ior: "|", ixor: "^", ishl: "<<", ishr: ">>", iushr: ">>>",
  ilt: "<", ile: "<=", igt: ">", ige: ">=", ieq: "==", ine: "!=",
  flt: "<", fle: "<=", fgt: ">", fge: ">=", feq: "==", fne: "!=",
  seq: "==", sne: "!=", req: "==", rne: "!=", sconcat: "+",
  ineg: "-", fneg: "-", dneg: "-", inot: "~", not: "!",
};

export function formatOperand(o: Operand): string {
  if (o.kind === "var") return o.name;
  if (o.kind === "temp") return `t${o.id}`;
  if (o.value === null) return "null";
  if (o.type === "String") return JSON.stringify(o.value);
  if (o.type === "char") return JSON.stringify(String.fromCharCode(o.value as number)).replaceAll('"', "'");
  return formatValue(o.type, o.value);
}

export function formatInstr(i: Instr): string {
  const f = formatOperand;
  const list = (items: Operand[]) => items.map(f).join(", ");
  const result = (dst: Operand | undefined, text: string) => (dst ? `${f(dst)} = ${text}` : text);
  switch (i.kind) {
    case "copy": return `${f(i.dst)} = ${f(i.src)}`;
    case "bin": return `${f(i.dst)} = ${f(i.a)} ${OP_TEXT[i.op]} ${f(i.b)}`;
    case "un": return `${f(i.dst)} = ${OP_TEXT[i.op] ?? i.op + " "}${f(i.a)}`;
    case "label": return `${i.name}:`;
    case "jump": return `goto ${i.label}`;
    case "ifFalse": return `ifFalse ${f(i.cond)} goto ${i.label}`;
    case "param": return `param ${f(i.value)}`;
    case "call": return result(i.dst, `call ${i.fn.name}, ${i.fn.params.length}`);
    case "invoke": return result(i.dst, `invoke ${i.label}, ${i.argc}`);
    case "virtual": return result(i.dst, `virtual ${i.key}, ${i.argc}`);
    case "aload": return `${f(i.dst)} = ${f(i.array)}[${f(i.index)}]`;
    case "astore": return `${f(i.array)}[${f(i.index)}] = ${f(i.value)}`;
    case "newarray": {
      let sizes = i.sizes.map((s) => `[${f(s)}]`).join("");
      const base = i.type.replace(/(\[\])+$/, "");
      sizes += "[]".repeat((i.type.length - base.length) / 2 - i.sizes.length);
      return `${f(i.dst)} = new ${base}${sizes}`;
    }
    case "arraylit": return `${f(i.dst)} = {${list(i.elements)}}`;
    case "getfield": return `${f(i.dst)} = ${f(i.object)}.${i.name}`;
    case "putfield": return `${f(i.object)}.${i.name} = ${f(i.value)}`;
    case "new": return `${f(i.dst)} = new ${i.className}`;
    case "ret": return i.value ? `ret ${f(i.value)}` : "ret";
  }
}

export function printTac(fn: TacFunction): string {
  return fn.code.map(formatInstr).join("\n") + "\n";
}
