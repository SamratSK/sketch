// The target language: instructions for our stack machine.
import type { Builtin } from "../builtins/registry.ts";
import type { Pos } from "../shared/diagnostics.ts";
import type { Op, Value } from "../shared/op.ts";

export type OpCode =
  | "PUSH" // push the constant `value`
  | "LOAD" // push local slot `arg`
  | "STORE" // pop into local slot `arg`
  | "GLOAD" // push global slot `arg`
  | "GSTORE" // pop into global slot `arg`
  | "POP" // discard the top value
  | "ALU" // pop one or two values, apply `op`, push the result
  | "JMP" // continue at instruction `arg`
  | "JZ" // pop; if it is zero (false), continue at instruction `arg`
  | "CALLB" // pop the arguments of `builtin`, call it, push any result
  | "CALL" // pop `argc` arguments and run function number `arg`
  | "CALLV" // like CALL, but the first argument's class chooses the method `value`
  | "RET" // leave the function
  | "RETV" // leave the function, giving back the top value
  | "ALOAD" // pop index and array, push the element
  | "ASTORE" // pop value, index and array; store the element
  | "NEWARR" // pop `argc` sizes and push a new array of type `value`
  | "ARRLIT" // pop `arg` elements and push them as an array
  | "GETF" // pop an object, push its field `arg`
  | "PUTF" // pop value and object; store field `arg`
  | "NEW"; // push a new object of class `value`

export type Instruction = {
  code: OpCode;
  arg?: number;
  value?: Value;
  argc?: number;
  op?: Op;
  builtin?: Builtin;
  pos?: Pos;
  comment?: string;
};

export type CodeFunction = { name: string; params: number; size: number; code: Instruction[]; library?: boolean };
export type CodeClass = { name: string; defaults: Value[]; vtable: Map<string, number> };
export type CodeProgram = { functions: CodeFunction[]; globals: Value[]; classes: CodeClass[] };

/** Everything after the instruction's name. */
export function operandText(i: Instruction): string {
  let text = "";
  if (i.code === "PUSH") text += ` ${typeof i.value === "string" ? JSON.stringify(i.value) : String(i.value)}`;
  if (i.arg !== undefined) text += ` ${i.arg}`;
  if (i.op) text += ` ${i.op}`;
  if (i.builtin) text += ` ${i.builtin.name}(${i.builtin.params.join(", ")})`;
  if (i.code !== "PUSH" && i.value !== undefined) text += ` ${String(i.value)}`;
  if (i.argc !== undefined) text += ` ${i.argc}`;
  return text.slice(1);
}

function formatInstruction(i: Instruction): string {
  const text = `${i.code} ${operandText(i)}`.trimEnd();
  return i.comment ? `${text.padEnd(18)} ; ${i.comment}` : text;
}

export function printCode(program: CodeProgram): string {
  const out: string[] = [`globals: ${program.globals.length}`];
  for (const f of program.functions) {
    if (f.library) continue;
    out.push("", `${f.name}:  (frame of ${f.size})`);
    f.code.forEach((i, n) => out.push(`  ${String(n).padStart(4, "0")}  ${formatInstruction(i)}`));
  }
  return out.join("\n") + "\n";
}
