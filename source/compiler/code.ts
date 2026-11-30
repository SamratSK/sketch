// The target language: instructions for our stack machine.
import type { Builtin } from "./builtins.ts";
import type { Pos } from "./diagnostics.ts";
import type { Op } from "./op.ts";

export type OpCode =
  | "PUSH" // push the constant `arg`
  | "LOAD" // push the value in slot `arg`
  | "STORE" // pop into slot `arg`
  | "POP" // discard the top value
  | "ALU" // pop one or two values, apply `op`, push the result
  | "JMP" // continue at instruction `arg`
  | "JZ" // pop; if it is zero (false), continue at instruction `arg`
  | "CALLB" // pop the arguments of `builtin`, call it, push any result
  | "RET"; // leave the current function

export type Instruction = {
  code: OpCode;
  arg?: number;
  op?: Op;
  builtin?: Builtin;
  pos?: Pos;
  comment?: string;
};

export type CodeFunction = { name: string; code: Instruction[] };
export type CodeProgram = { functions: CodeFunction[]; slotCount: number };

function formatInstruction(i: Instruction): string {
  let text: string = i.code;
  if (i.arg !== undefined) text += ` ${i.arg}`;
  if (i.op) text += ` ${i.op}`;
  if (i.builtin) text += ` ${i.builtin.name}(${i.builtin.params.join(", ")})`;
  return i.comment ? `${text.padEnd(18)} ; ${i.comment}` : text;
}

export function printCode(program: CodeProgram): string {
  const out: string[] = [`slots: ${program.slotCount}`];
  for (const f of program.functions) {
    out.push("", `${f.name}:`);
    f.code.forEach((i, n) => out.push(`  ${String(n).padStart(4, "0")}  ${formatInstruction(i)}`));
  }
  return out.join("\n") + "\n";
}
