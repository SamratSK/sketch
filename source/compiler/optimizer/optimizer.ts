// Phase 5: improves the three-address code. One function per technique; they are
// repeated until nothing changes. A basic block ends at a label and after any
// jump or return, and most passes work within one block.
//
// Safety rules: calling our own code may change any global variable, built-ins
// change no variables, and array elements and fields are never remembered.
import { evalOp, type Op } from "../shared/op.ts";
import { formatInstr, type Instr, type Operand, type TacFunction, type TacProgram } from "../tac/tac.ts";
import type { Type } from "../shared/types.ts";

type Const = Extract<Operand, { kind: "const" }>;

const isConst = (o: Operand): o is Const => o.kind === "const";
const canTrap = (op: Op) => op === "idiv" || op === "imod";
const endsBlock = (i: Instr) => i.kind === "jump" || i.kind === "ifFalse" || i.kind === "ret";
const runsOurCode = (i: Instr) => i.kind === "invoke" || i.kind === "virtual";

/** A text that is equal exactly when two operands are the same thing. */
function key(o: Operand): string {
  if (o.kind === "var") return `${o.global ? "g" : "l"}${o.slot}`;
  if (o.kind === "temp") return `t${o.id}`;
  return `c${o.type}:${Object.is(o.value, -0) ? "-0" : typeof o.value === "string" ? JSON.stringify(o.value) : String(o.value)}`;
}

const isGlobal = (k: string) => k.startsWith("g");

function resultType(op: Op): Type {
  if (op === "sconcat" || op.endsWith("2s")) return "String";
  if (["fadd", "fsub", "fmul", "fdiv", "fmod", "fneg", "i2f", "d2f"].includes(op)) return "float";
  if (["dadd", "dsub", "dmul", "ddiv", "dmod", "dneg"].includes(op)) return "double";
  if (op === "i2b") return "byte";
  if (op === "i2c") return "char";
  if (op === "not" || /^[ifsr](lt|le|gt|ge|eq|ne)$/.test(op)) return "boolean";
  return "int";
}

/** The operand an instruction writes to, if any. */
function target(i: Instr): Operand | undefined {
  return "dst" in i ? i.dst : undefined;
}

/** The same instruction with every operand it reads passed through `change`. */
function mapReads(i: Instr, change: (o: Operand) => Operand): Instr {
  switch (i.kind) {
    case "copy": return { ...i, src: change(i.src) };
    case "bin": return { ...i, a: change(i.a), b: change(i.b) };
    case "un": return { ...i, a: change(i.a) };
    case "ifFalse": return { ...i, cond: change(i.cond) };
    case "param": return { ...i, value: change(i.value) };
    case "aload": return { ...i, array: change(i.array), index: change(i.index) };
    case "astore": return { ...i, array: change(i.array), index: change(i.index), value: change(i.value) };
    case "newarray": return { ...i, sizes: i.sizes.map(change) };
    case "arraylit": return { ...i, elements: i.elements.map(change) };
    case "getfield": return { ...i, object: change(i.object) };
    case "putfield": return { ...i, object: change(i.object), value: change(i.value) };
    case "ret": return i.value ? { ...i, value: change(i.value) } : i;
    default: return i;
  }
}

/** Constant folding: do the arithmetic now if all inputs are known. */
function foldConstants(code: Instr[]): Instr[] {
  return code.flatMap((i): Instr[] => {
    const folded = (dst: Operand, op: Op, a: Const, b?: Const): Instr[] => [
      { kind: "copy", dst, src: { kind: "const", type: resultType(op), value: evalOp(op, a.value, b?.value) } },
    ];
    if (i.kind === "bin" && isConst(i.a) && isConst(i.b)) {
      if (canTrap(i.op) && i.b.value === 0) return [i]; // must still fail when run
      // Very long text is built when the program runs, not stored in the code.
      if (i.op === "sconcat" && String(i.a.value).length + String(i.b.value).length > 1000) return [i];
      return folded(i.dst, i.op, i.a, i.b);
    }
    if (i.kind === "un" && isConst(i.a)) return folded(i.dst, i.op, i.a);
    if (i.kind === "ifFalse" && isConst(i.cond)) {
      return i.cond.value === 0 ? [{ kind: "jump", label: i.label }] : [];
    }
    return [i];
  });
}

/** Constant and copy propagation: after `x = y`, read y wherever x is read. */
function propagate(code: Instr[]): Instr[] {
  const known = new Map<string, Operand>();
  const forget = (stale: (name: string) => boolean) => {
    for (const [name, source] of known) if (stale(name) || stale(key(source))) known.delete(name);
  };
  return code.map((original) => {
    if (original.kind === "label") known.clear();
    const i = mapReads(original, (o) => known.get(key(o)) ?? o);
    if (runsOurCode(i)) forget(isGlobal);
    const dst = target(i);
    if (dst) {
      // dst changed, so forget what we knew about it and about copies of it.
      const k = key(dst);
      forget((name) => name === k);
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
    if (op === "imul" || op === "fmul" || op === "dmul") {
      if (is(b, 1)) return copy(a);
      if (is(a, 1)) return copy(b);
    }
    if ((op === "idiv" || op === "fdiv" || op === "ddiv") && is(b, 1)) return copy(a);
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
  const forget = (stale: (name: string) => boolean) => {
    available = new Map([...available].filter(([, e]) => !stale(key(e.result)) && !e.uses.some(stale)));
  };
  return code.map((i): Instr => {
    if (i.kind === "label") available.clear();
    if (runsOurCode(i)) forget(isGlobal);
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
      forget((name) => name === k);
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

/** Dead-code elimination, part 2: results that nothing reads. */
function removeDeadAssignments(code: Instr[], isRead: (k: string) => boolean): Instr[] {
  return code.flatMap((i): Instr[] => {
    const dst = target(i);
    if (!dst || isRead(key(dst))) return [i];
    // A call still has effects; only its unused result goes.
    if (i.kind === "call" || i.kind === "invoke" || i.kind === "virtual") return [{ ...i, dst: undefined }];
    if (i.kind === "copy" || i.kind === "un" || i.kind === "arraylit" || i.kind === "new") return [];
    if (i.kind === "bin" && (!canTrap(i.op) || (isConst(i.b) && i.b.value !== 0))) return [];
    return [i]; // it can fail at run time (division, index, null), so it stays
  });
}

function readsOf(fn: TacFunction, into: Set<string>): Set<string> {
  for (const i of fn.code) mapReads(i, (o) => (into.add(key(o)), o));
  return into;
}

export function optimize(program: TacProgram): TacProgram {
  let functions = program.functions;
  const text = () => functions.map((f) => f.code.map(formatInstr).join("\n")).join("\n\n");
  let before: string;
  let rounds = 0;
  do {
    before = text();
    functions = functions.map((f) => {
      let code = foldConstants(f.code);
      code = propagate(code);
      code = simplifyAlgebra(code);
      code = eliminateCommonSubexpressions(code);
      return { ...f, code: removeUnreachable(code) };
    });
    // Globals are shared, so "is it ever read?" is asked of the whole program;
    // locals and temporaries belong to one function.
    const globals = new Set<string>();
    functions.forEach((f) => readsOf(f, globals));
    functions = functions.map((f) => {
      const own = readsOf(f, new Set());
      return { ...f, code: removeDeadAssignments(f.code, (k) => (isGlobal(k) ? globals : own).has(k)) };
    });
  } while (text() !== before && ++rounds < 20);
  return { ...program, functions };
}
