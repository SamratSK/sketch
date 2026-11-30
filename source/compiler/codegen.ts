// Phase 6: turns three-address code into stack-machine instructions.
// Each TAC instruction becomes: load the operands, operate, store the result.
import type { CodeFunction, CodeProgram, Instruction } from "./code.ts";
import { formatOperand, type Operand, type TacFunction, type TacProgram } from "./tac.ts";

export function generateCode(tac: TacProgram): CodeProgram {
  // Temporaries live in the slots after the variables.
  const slotOf = (o: Operand) => (o.kind === "temp" ? tac.slotCount + o.id - 1 : o.kind === "var" ? o.slot : -1);
  let temps = 0;

  function load(o: Operand): Instruction {
    if (o.kind === "const") return { code: "PUSH", arg: o.value, comment: o.type === "int" ? undefined : formatOperand(o) };
    return { code: "LOAD", arg: slotOf(o), comment: formatOperand(o) };
  }

  function store(o: Operand): Instruction {
    if (o.kind === "temp") temps = Math.max(temps, o.id);
    return { code: "STORE", arg: slotOf(o), comment: formatOperand(o) };
  }

  function translate(fn: TacFunction): CodeFunction {
    const code: Instruction[] = [];
    const labels = new Map<string, number>();
    const jumps: { instruction: Instruction; label: string }[] = [];
    const jump = (kind: "JMP" | "JZ", label: string) => {
      const instruction: Instruction = { code: kind, comment: label };
      jumps.push({ instruction, label });
      code.push(instruction);
    };

    for (const i of fn.code) {
      switch (i.kind) {
        case "copy":
          code.push(load(i.src), store(i.dst));
          break;
        case "bin":
          code.push(load(i.a), load(i.b), { code: "ALU", op: i.op, pos: i.pos }, store(i.dst));
          break;
        case "un":
          code.push(load(i.a), { code: "ALU", op: i.op }, store(i.dst));
          break;
        case "label":
          labels.set(i.name, code.length);
          break;
        case "jump":
          jump("JMP", i.label);
          break;
        case "ifFalse":
          code.push(load(i.cond));
          jump("JZ", i.label);
          break;
        case "param":
          code.push(load(i.value));
          break;
        case "call":
          code.push({ code: "CALLB", builtin: i.fn, pos: i.pos });
          if (i.dst) code.push(store(i.dst));
          else if (i.fn.result !== "void") code.push({ code: "POP" });
          break;
        case "ret":
          code.push({ code: "RET" });
          break;
      }
    }
    for (const { instruction, label } of jumps) instruction.arg = labels.get(label)!;
    return { name: fn.name, code };
  }

  const functions = tac.functions.map(translate);
  return { functions, slotCount: tac.slotCount + temps };
}
