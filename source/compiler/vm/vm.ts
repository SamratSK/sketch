// The virtual machine: runs the target code one instruction at a time.
import type { CodeClass, CodeFunction, CodeProgram, Instruction } from "../codegen/code.ts";
import type { Pos } from "../shared/diagnostics.ts";
import { type Env, ProgramExit, RuntimeError } from "./env.ts";
import { DivideByZero, evalOp, UNARY_OPS, type Value } from "../shared/op.ts";
import { defaultValue, elementOf, type Type } from "../shared/types.ts";

export { RuntimeError };

const MAX_CALL_DEPTH = 5000;
const MAX_ELEMENTS = 10_000_000;
const NOWHERE: Pos = { line: 1, col: 1 };

/** An object made from one of the program's classes. */
type Instance = { type: CodeClass; fields: Value[] };

type Frame = { fn: CodeFunction; ip: number; slots: any[] };

export class Vm {
  private globals: any[];
  private classes: Map<string, CodeClass>;

  constructor(
    private program: CodeProgram,
    private env: Env,
  ) {
    this.globals = program.globals.slice();
    this.classes = new Map(program.classes.map((c) => [c.name, c]));
  }

  has(name: string): boolean {
    return this.program.functions.some((f) => f.name === name);
  }

  /** Runs one function to its end. Global variables keep their values. */
  run(name: string, args: Value[] = []): void {
    const start = this.program.functions.find((f) => f.name === name);
    if (!start) return;
    const globals = this.globals;
    const stack: any[] = [];
    const callers: Frame[] = [];
    let frame = this.frame(start, args);

    while (true) {
      const i: Instruction = frame.fn.code[frame.ip++]!;
      switch (i.code) {
        case "PUSH":
          stack.push(i.value);
          break;
        case "LOAD":
          stack.push(frame.slots[i.arg!]);
          break;
        case "STORE":
          frame.slots[i.arg!] = stack.pop();
          break;
        case "GLOAD":
          stack.push(globals[i.arg!]);
          break;
        case "GSTORE":
          globals[i.arg!] = stack.pop();
          break;
        case "POP":
          stack.pop();
          break;
        case "ALU": {
          const op = i.op!;
          const b = UNARY_OPS.includes(op) ? 0 : stack.pop();
          try {
            stack.push(evalOp(op, stack.pop(), b));
          } catch (error) {
            if (error instanceof DivideByZero) throw new RuntimeError(error.message, i.pos!);
            throw this.failure(error, i.pos);
          }
          break;
        }
        case "JMP":
          frame.ip = i.arg!;
          break;
        case "JZ":
          if (stack.pop() === 0) frame.ip = i.arg!;
          break;
        case "CALLB": {
          const fn = i.builtin!;
          const count = fn.params.length;
          const values = count ? stack.splice(stack.length - count, count) : [];
          try {
            const result = fn.impl(this.env, values, i.pos!, fn);
            if (fn.result !== "void") stack.push(result);
          } catch (error) {
            if (error instanceof ProgramExit) throw error;
            throw this.failure(error, i.pos);
          }
          break;
        }
        case "CALL":
        case "CALLV": {
          const values = i.argc ? stack.splice(stack.length - i.argc, i.argc) : [];
          let number = i.arg;
          if (i.code === "CALLV") {
            const object = values[0] as Instance | null;
            const key = i.value as string;
            if (object === null) throw new RuntimeError(`cannot call ${key.split("(")[0]}() on null`, i.pos!);
            number = object.type.vtable.get(key);
          }
          if (callers.length >= MAX_CALL_DEPTH) {
            throw new RuntimeError("calls are nested too deep; does a function call itself without end?", i.pos!);
          }
          callers.push(frame);
          frame = this.frame(this.program.functions[number!]!, values);
          break;
        }
        case "RET":
        case "RETV": {
          // RETV leaves its value on the stack for the caller.
          const caller = callers.pop();
          if (!caller) return;
          frame = caller;
          break;
        }
        case "ALOAD": {
          const index = stack.pop();
          const array = stack.pop();
          stack.push(array?.[this.element(array, index, i.pos!)]);
          break;
        }
        case "ASTORE": {
          const value = stack.pop();
          const index = stack.pop();
          const array = stack.pop();
          array[this.element(array, index, i.pos!)] = value;
          break;
        }
        case "NEWARR": {
          const sizes = stack.splice(stack.length - i.argc!, i.argc!);
          stack.push(this.newArray(i.value as Type, sizes, i.pos!));
          break;
        }
        case "ARRLIT":
          stack.push(i.arg ? stack.splice(stack.length - i.arg, i.arg) : []);
          break;
        case "GETF": {
          const object = stack.pop() as Instance | null;
          if (object === null) throw new RuntimeError(`cannot read '${i.comment}' of null`, i.pos!);
          stack.push(object.fields[i.arg!]);
          break;
        }
        case "PUTF": {
          const value = stack.pop();
          const object = stack.pop() as Instance | null;
          if (object === null) throw new RuntimeError(`cannot set '${i.comment}' of null`, i.pos!);
          object.fields[i.arg!] = value;
          break;
        }
        case "NEW": {
          const name = i.value as string;
          if (name === "ArrayList") stack.push([]);
          else if (name === "HashMap") stack.push(new Map());
          else {
            const type = this.classes.get(name)!;
            stack.push({ type, fields: type.defaults.slice() } satisfies Instance);
          }
          break;
        }
      }
    }
  }

  private frame(fn: CodeFunction, args: Value[]): Frame {
    const slots = new Array<any>(fn.size).fill(0);
    for (let n = 0; n < args.length; n++) slots[n] = args[n];
    return { fn, ip: 0, slots };
  }

  /** Checks an array access and returns the index. */
  private element(array: unknown[] | null, index: number, pos: Pos): number {
    if (array === null) throw new RuntimeError("the array is null", pos);
    if (index < 0 || index >= array.length) {
      throw new RuntimeError(`index ${index} is out of range for an array of length ${array.length}`, pos);
    }
    return index;
  }

  private newArray(type: Type, sizes: number[], pos: Pos): Value[] {
    let total = 1;
    for (const size of sizes) {
      if (size < 0) throw new RuntimeError(`array size ${size} is negative`, pos);
      total *= Math.max(size, 1);
      if (total > MAX_ELEMENTS) throw new RuntimeError("the array is too large", pos);
    }
    const build = (t: Type, depth: number): Value[] => {
      const element = elementOf(t);
      return Array.from({ length: sizes[depth]! }, () =>
        depth + 1 < sizes.length ? build(element, depth + 1) : defaultValue(element),
      );
    };
    return build(type, 0);
  }

  /** Any other failure inside an operation becomes a runtime error with a line. */
  private failure(error: unknown, pos: Pos = NOWHERE): RuntimeError {
    if (error instanceof RuntimeError) return error;
    if (error instanceof RangeError) return new RuntimeError("a value is too large", pos);
    if (error instanceof TypeError) return new RuntimeError("a value here is null or invalid", pos);
    return new RuntimeError(error instanceof Error ? error.message : String(error), pos);
  }
}
