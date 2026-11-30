// The virtual machine: runs the target code one instruction at a time.
import type { CodeProgram, Instruction } from "./code.ts";
import { type Env, RuntimeError } from "./env.ts";
import { DivideByZero, evalOp, UNARY_OPS } from "./op.ts";

export { RuntimeError };

export class Vm {
  private slots: number[];

  constructor(
    private program: CodeProgram,
    private env: Env,
  ) {
    this.slots = new Array<number>(program.slotCount).fill(0);
  }

  has(name: string): boolean {
    return this.program.functions.some((f) => f.name === name);
  }

  /** Runs one function to its end. Variables keep their values between calls. */
  run(name: string): void {
    const code = this.program.functions.find((f) => f.name === name)?.code;
    if (!code) return;
    const slots = this.slots;
    const stack: number[] = [];
    let ip = 0;

    while (true) {
      const i: Instruction = code[ip++]!;
      switch (i.code) {
        case "PUSH":
          stack.push(i.arg!);
          break;
        case "LOAD":
          stack.push(slots[i.arg!]!);
          break;
        case "STORE":
          slots[i.arg!] = stack.pop()!;
          break;
        case "POP":
          stack.pop();
          break;
        case "ALU": {
          const op = i.op!;
          const b = UNARY_OPS.includes(op) ? 0 : stack.pop()!;
          try {
            stack.push(evalOp(op, stack.pop()!, b));
          } catch (error) {
            if (error instanceof DivideByZero) throw new RuntimeError(error.message, i.pos!);
            throw error;
          }
          break;
        }
        case "JMP":
          ip = i.arg!;
          break;
        case "JZ":
          if (stack.pop() === 0) ip = i.arg!;
          break;
        case "CALLB": {
          const fn = i.builtin!;
          const args = stack.splice(stack.length - fn.params.length, fn.params.length);
          const result = fn.impl(this.env, args, i.pos!);
          if (fn.result !== "void") stack.push(result);
          break;
        }
        case "RET":
          return;
      }
    }
  }
}
