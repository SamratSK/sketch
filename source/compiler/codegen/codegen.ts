// Phase 6: turns three-address code into stack-machine instructions.
// Each TAC instruction becomes: load the operands, operate, store the result.
import type { CodeFunction, CodeProgram, Instruction, OpCode } from "./code.ts";
import { formatOperand, type Operand, type TacFunction, type TacProgram } from "../tac/tac.ts";
import { defaultValue } from "../shared/types.ts";

export function generateCode(tac: TacProgram): CodeProgram {
  const numbers = new Map(tac.functions.map((f, n) => [f.name, n]));

  function translate(fn: TacFunction): CodeFunction {
    const code: Instruction[] = [];
    const labels = new Map<string, number>();
    const jumps: { instruction: Instruction; label: string }[] = [];
    const emit = (...list: Instruction[]) => code.push(...list);

    // A frame holds the parameters and locals first, then the temporaries.
    const slot = (o: Operand) => (o.kind === "temp" ? fn.locals + o.id - 1 : o.kind === "var" ? o.slot : -1);
    const access = (o: Operand, kind: "LOAD" | "STORE"): Instruction => {
      const global = o.kind === "var" && o.global;
      return { code: (global ? "G" + kind : kind) as OpCode, arg: slot(o), comment: formatOperand(o) };
    };
    const load = (o: Operand): Instruction => (o.kind === "const" ? { code: "PUSH", value: o.value, comment: constantNote(o) } : access(o, "LOAD"));
    const store = (o: Operand) => access(o, "STORE");
    const jump = (kind: "JMP" | "JZ", label: string) => {
      const instruction: Instruction = { code: kind, comment: label };
      jumps.push({ instruction, label });
      emit(instruction);
    };

    for (const i of fn.code) {
      switch (i.kind) {
        case "copy":
          emit(load(i.src), store(i.dst));
          break;
        case "bin":
          emit(load(i.a), load(i.b), { code: "ALU", op: i.op, pos: i.pos }, store(i.dst));
          break;
        case "un":
          emit(load(i.a), { code: "ALU", op: i.op }, store(i.dst));
          break;
        case "label":
          labels.set(i.name, code.length);
          break;
        case "jump":
          jump("JMP", i.label);
          break;
        case "ifFalse":
          emit(load(i.cond));
          jump("JZ", i.label);
          break;
        case "param":
          emit(load(i.value));
          break;
        case "call":
          emit({ code: "CALLB", builtin: i.fn, pos: i.pos });
          if (i.dst) emit(store(i.dst));
          else if (i.fn.result !== "void") emit({ code: "POP" });
          break;
        case "invoke":
        case "virtual":
          emit(
            i.kind === "invoke"
              ? { code: "CALL", arg: numbers.get(i.label)!, argc: i.argc, pos: i.pos, comment: i.label }
              : { code: "CALLV", value: i.key, argc: i.argc, pos: i.pos },
          );
          if (i.dst) emit(store(i.dst));
          else if (i.returns) emit({ code: "POP" });
          break;
        case "aload":
          emit(load(i.array), load(i.index), { code: "ALOAD", pos: i.pos }, store(i.dst));
          break;
        case "astore":
          emit(load(i.array), load(i.index), load(i.value), { code: "ASTORE", pos: i.pos });
          break;
        case "newarray":
          emit(...i.sizes.map(load), { code: "NEWARR", value: i.type, argc: i.sizes.length, pos: i.pos }, store(i.dst));
          break;
        case "arraylit":
          emit(...i.elements.map(load), { code: "ARRLIT", arg: i.elements.length }, store(i.dst));
          break;
        case "getfield":
          emit(load(i.object), { code: "GETF", arg: i.field, pos: i.pos, comment: i.name }, store(i.dst));
          break;
        case "putfield":
          emit(load(i.object), load(i.value), { code: "PUTF", arg: i.field, pos: i.pos, comment: i.name });
          break;
        case "new":
          emit({ code: "NEW", value: i.className }, store(i.dst));
          break;
        case "ret":
          if (i.value) emit(load(i.value), { code: "RETV" });
          else emit({ code: "RET" });
          break;
      }
    }
    for (const { instruction, label } of jumps) instruction.arg = labels.get(label)!;
    return { name: fn.name, params: fn.params, size: fn.locals + fn.temps, code, library: fn.library };
  }

  /** Whole numbers explain themselves; other constants get a comment. */
  function constantNote(o: Extract<Operand, { kind: "const" }>): string | undefined {
    return o.type === "int" || o.type === "String" || o.value === null ? undefined : formatOperand(o);
  }

  return {
    functions: tac.functions.map(translate),
    globals: tac.globals.map(defaultValue),
    classes: tac.classes.map((c) => ({
      name: c.name,
      defaults: c.fieldTypes.map(defaultValue),
      vtable: new Map([...c.vtable].map(([key, label]) => [key, numbers.get(label)!])),
    })),
  };
}
