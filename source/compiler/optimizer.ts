// Phase 5: improves the three-address code. One function per technique; they are
// repeated until nothing changes. A basic block ends at a label and after any
// jump or return, and most passes work within one block.
import type { Type } from "./ast.ts";
import { evalOp, type Op } from "./op.ts";
import { formatInstr, type Instr, type Operand, type TacProgram } from "./tac.ts";

type Const = Extract<Operand, { kind: "const" }>;

const isConst = (o: Operand): o is Const => o.kind === "const";
const canTrap = (op: Op) => op === "idiv" || op === "imod";
const endsBlock = (i: Instr) => i.kind === "jump" || i.kind === "ifFalse" || i.kind === "ret";

/** A text that is equal exactly when two operands are the same thing. */
function key(o: Operand): string {
  if (o.kind === "var") return `v${o.slot}`;
  if (o.kind === "temp") return `t${o.id}`;
  return `c${o.type}:${Object.is(o.value, -0) ? "-0" : o.value}`;
}

function resultType(op: Op): Type {
  if (op === "i2f" || ["fadd", "fsub", "fmul", "fdiv", "fmod", "fneg"].includes(op)) return "float";
  if (op === "f2i" || ["iadd", "isub", "imul", "idiv", "imod", "ineg"].includes(op)) return "int";
  return "boolean";
}

/** The operand an instruction writes to, if any. */
function target(i: Instr): Operand | undefined {
  return i.kind === "copy" || i.kind === "bin" || i.kind === "un" || i.kind === "call" ? i.dst : undefined;
}

/** The same instruction with every operand it reads passed through `change`. */
function mapReads(i: Instr, change: (o: Operand) => Operand): Instr {
  switch (i.kind) {
    case "copy": return { ...i, src: change(i.src) };
    case "bin": return { ...i, a: change(i.a), b: change(i.b) };
    case "un": return { ...i, a: change(i.a) };
    case "ifFalse": return { ...i, cond: change(i.cond) };
    case "param": return { ...i, value: change(i.value) };
    default: return i;
  }
}

/** Constant folding: do the arithmetic now if all inputs are known. */
function foldConstants(code: Instr[]): Instr[] {
  return code.flatMap((i): Instr[] => {
    const constant = (op: Op, value: number): Const => ({ kind: "const", type: resultType(op), value });
    if (i.kind === "bin" && isConst(i.a) && isConst(i.b)) {
      if (canTrap(i.op) && i.b.value === 0) return [i]; // must still fail when run
      return [{ kind: "copy", dst: i.dst, src: constant(i.op, evalOp(i.op, i.a.value, i.b.value)) }];
    }
    if (i.kind === "un" && isConst(i.a)) {
      return [{ kind: "copy", dst: i.dst, src: constant(i.op, evalOp(i.op, i.a.value)) }];
    }
    if (i.kind === "ifFalse" && isConst(i.cond)) {
      return i.cond.value === 0 ? [{ kind: "jump", label: i.label }] : [];
    }
    return [i];
  });
}

/** Constant and copy propagation: after `x = y`, read y wherever x is read. */
function propagate(code: Instr[]): Instr[] {
  const known = new Map<string, Operand>();
  return code.map((original) => {
    if (original.kind === "label") known.clear();
    const i = mapReads(original, (o) => known.get(key(o)) ?? o);
    const dst = target(i);
    if (dst) {
      // dst changed, so forget what we knew about it and about copies of it.
      const k = key(dst);
      known.delete(k);
      for (const [name, source] of known) if (key(source) === k) known.delete(name);
      if (i.kind === "copy" && key(i.src) !== k) known.set(k, i.src);
    }
    if (endsBlock(i)) known.clear();
    return i;
  });
}

/** Algebraic simplification: x + 0, x * 1 and friends. */
function simplifyAlgebra(code: Instr[]): Instr[] {
  return code.map((i): Instr => {
    if (i.kind !== "bin") return i;
    const { op, a, b, dst } = i;
    const is = (o: Operand, n: number) => isConst(o) && o.value === n;
    const copy = (src: Operand): Instr => ({ kind: "copy", dst, src });
    // For floats only multiplying or dividing by one is safe (NaN, -0.0, Infinity).
    if (op === "imul" || op === "fmul") {
      if (is(b, 1)) return copy(a);
      if (is(a, 1)) return copy(b);
    }
    if ((op === "idiv" || op === "fdiv") && is(b, 1)) return copy(a);
    if (op === "iadd") {
      if (is(b, 0)) return copy(a);
      if (is(a, 0)) return copy(b);
    }
    if (op === "isub" && is(b, 0)) return copy(a);
    if (op === "imul" && (is(a, 0) || is(b, 0))) return copy({ kind: "const", type: "int", value: 0 });
    return i;
  });
}

/** Common-subexpression elimination: reuse a result that is already computed. */
function eliminateCommonSubexpressions(code: Instr[]): Instr[] {
  let available = new Map<string, { result: Operand; uses: string[] }>();
  return code.map((i): Instr => {
    if (i.kind === "label") available.clear();
    let out = i;
    let expression: string | undefined;
    let uses: string[] = [];
    if (i.kind === "bin" || i.kind === "un") {
      uses = i.kind === "bin" ? [key(i.a), key(i.b)] : [key(i.a)];
      expression = `${i.op} ${uses.join(" ")}`;
      const previous = available.get(expression);
      if (previous) out = { kind: "copy", dst: i.dst, src: previous.result };
    }
    const dst = target(out);
    if (dst) {
      const k = key(dst);
      available = new Map([...available].filter(([, e]) => key(e.result) !== k && !e.uses.includes(k)));
      if (expression && out === i && !uses.includes(k)) available.set(expression, { result: dst, uses });
    }
    if (endsBlock(out)) available.clear();
    return out;
  });
}

/** Dead-code elimination, part 1: instructions that can never be reached. */
function removeUnreachable(code: Instr[]): Instr[] {
  let reachable = true;
  const live = code.filter((i) => {
    if (i.kind === "label") reachable = true;
    const keep = reachable;
    if (i.kind === "jump" || i.kind === "ret") reachable = false;
    return keep;
  });
  // A jump to the very next instruction does nothing.
  const useful = live.filter((i, n) => {
    const next = live[n + 1];
    return !(i.kind === "jump" && next?.kind === "label" && next.name === i.label);
  });
  const targets = new Set(useful.flatMap((i) => (i.kind === "jump" || i.kind === "ifFalse" ? [i.label] : [])));
  return useful.filter((i) => i.kind !== "label" || targets.has(i.name));
}

/** Dead-code elimination, part 2: results that nothing in the program reads. */
function removeDeadAssignments(code: Instr[], read: Set<string>): Instr[] {
  return code.flatMap((i): Instr[] => {
    const dst = target(i);
    if (!dst || read.has(key(dst))) return [i];
    if (i.kind === "call") return [{ ...i, dst: undefined }]; // the call still has effects
    if (i.kind === "bin" && canTrap(i.op) && !(isConst(i.b) && i.b.value !== 0)) return [i];
    return [];
  });
}

export function optimize(program: TacProgram): TacProgram {
  let functions = program.functions;
  const text = () => functions.map((f) => f.code.map(formatInstr).join("\n")).join("\n\n");
  let before: string;
  do {
    before = text();
    functions = functions.map((f) => {
      let code = foldConstants(f.code);
      code = propagate(code);
      code = simplifyAlgebra(code);
      code = eliminateCommonSubexpressions(code);
      return { name: f.name, code: removeUnreachable(code) };
    });
    // Globals are shared, so "is it ever read?" is asked of the whole program.
    const read = new Set<string>();
    for (const f of functions) {
      for (const i of f.code) mapReads(i, (o) => (read.add(key(o)), o));
    }
    functions = functions.map((f) => ({ name: f.name, code: removeDeadAssignments(f.code, read) }));
  } while (text() !== before);
  return { functions, slotCount: program.slotCount };
}
