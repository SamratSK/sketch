// Phase 4: turns the checked tree into three-address code.
import type { CallExpr, Expr, Stmt, Type } from "./ast.ts";
import type { Checked } from "./checker.ts";
import type { Pos } from "./diagnostics.ts";
import type { Op } from "./op.ts";
import type { Sym } from "./symbols.ts";
import type { Instr, Operand, TacFunction, TacProgram } from "./tac.ts";
import type { TokenType } from "./token.ts";

const INT_OPS: Partial<Record<TokenType, Op>> = {
  "+": "iadd", "-": "isub", "*": "imul", "/": "idiv", "%": "imod",
  "<": "ilt", "<=": "ile", ">": "igt", ">=": "ige", "==": "ieq", "!=": "ine",
};
const FLOAT_OPS: Partial<Record<TokenType, Op>> = {
  "+": "fadd", "-": "fsub", "*": "fmul", "/": "fdiv", "%": "fmod",
  "<": "flt", "<=": "fle", ">": "fgt", ">=": "fge", "==": "feq", "!=": "fne",
};

export function generateTac(checked: Checked): TacProgram {
  let code: Instr[] = [];
  let temps = 0;
  let labels = 0;

  const names = new Map<string, number>();
  for (const s of checked.symbols.all) names.set(s.name, (names.get(s.name) ?? 0) + 1);

  const temp = (): Operand => ({ kind: "temp", id: ++temps });
  const label = () => `L${++labels}`;
  const emit = (i: Instr) => code.push(i);
  const variable = (s: Sym): Operand => ({
    kind: "var", slot: s.slot, name: names.get(s.name)! > 1 ? `${s.name}#${s.slot}` : s.name,
  });
  const constant = (type: Type, value: number): Operand => ({ kind: "const", type, value });
  const typeOf = (e: Expr) => checked.types.get(e)!;

  function build(name: string, body: Stmt[]): TacFunction {
    code = [];
    body.forEach(stmt);
    emit({ kind: "ret" });
    return { name, code };
  }

  function unary(op: Op, a: Operand): Operand {
    const dst = temp();
    emit({ kind: "un", dst, op, a });
    return dst;
  }

  function binary(op: Op, a: Operand, b: Operand, pos: Pos): Operand {
    const dst = temp();
    emit({ kind: "bin", dst, op, a, b, pos });
    return dst;
  }

  /** Evaluates an expression and converts int to float where a float is wanted. */
  function value(e: Expr, wanted: Type): Operand {
    const operand = expr(e);
    return wanted === "float" && typeOf(e) === "int" ? unary("i2f", operand) : operand;
  }

  function expr(e: Expr): Operand {
    switch (e.kind) {
      case "int": return constant("int", e.value);
      case "float": return constant("float", e.value);
      case "bool": return constant("boolean", e.value ? 1 : 0);
      case "color": return constant("color", e.value);
      case "var": return variable(checked.refs.get(e)!);
      case "call": return call(e, true)!;
      case "unary": {
        const a = expr(e.operand);
        if (e.op === "!") return unary("not", a);
        return unary(typeOf(e) === "float" ? "fneg" : "ineg", a);
      }
      case "binary": {
        if (e.op === "&&" || e.op === "||") return shortCircuit(e.op, e.left, e.right);
        const isFloat = typeOf(e.left) === "float" || typeOf(e.right) === "float";
        const type = isFloat ? "float" : typeOf(e.left);
        const a = value(e.left, type);
        const b = value(e.right, type);
        return binary((isFloat ? FLOAT_OPS : INT_OPS)[e.op]!, a, b, e.pos);
      }
    }
  }

  /** The right side runs only if the left side does not decide the result. */
  function shortCircuit(op: "&&" | "||", left: Expr, right: Expr): Operand {
    const dst = temp();
    const end = label();
    emit({ kind: "copy", dst, src: expr(left) });
    if (op === "&&") {
      emit({ kind: "ifFalse", cond: dst, label: end });
    } else {
      const evaluateRight = label();
      emit({ kind: "ifFalse", cond: dst, label: evaluateRight });
      emit({ kind: "jump", label: end });
      emit({ kind: "label", name: evaluateRight });
    }
    emit({ kind: "copy", dst, src: expr(right) });
    emit({ kind: "label", name: end });
    return dst;
  }

  function call(c: CallExpr, wantResult: boolean): Operand | undefined {
    const fn = checked.calls.get(c)!;
    // int() and float() are conversions, so they become unary operations.
    if (fn.name === "int" || fn.name === "float") {
      const a = expr(c.args[0]!);
      if (fn.name === typeOf(c.args[0]!)) return a;
      return unary(fn.name === "int" ? "f2i" : "i2f", a);
    }
    // All arguments first, so the params of one call stay together.
    const args = c.args.map((a, i) => value(a, fn.params[i]!));
    for (const a of args) emit({ kind: "param", value: a });
    const dst = wantResult && fn.result !== "void" ? temp() : undefined;
    emit({ kind: "call", dst, fn, pos: c.pos });
    return dst;
  }

  function stmt(s: Stmt): void {
    switch (s.kind) {
      case "varDecl": {
        const symbol = checked.refs.get(s)!;
        const src = s.init ? value(s.init, s.type) : constant(s.type, 0);
        emit({ kind: "copy", dst: variable(symbol), src });
        return;
      }
      case "assign": {
        const symbol = checked.refs.get(s)!;
        const src = value(s.value, symbol.type);
        emit({ kind: "copy", dst: variable(symbol), src });
        return;
      }
      case "exprStmt":
        call(s.call, false);
        return;
      case "block":
        return s.body.forEach(stmt);
      case "if": {
        const orElse = label();
        emit({ kind: "ifFalse", cond: expr(s.cond), label: orElse });
        stmt(s.then);
        if (!s.orElse) {
          emit({ kind: "label", name: orElse });
          return;
        }
        const end = label();
        emit({ kind: "jump", label: end });
        emit({ kind: "label", name: orElse });
        stmt(s.orElse);
        emit({ kind: "label", name: end });
        return;
      }
      case "while":
        return loop(s.cond, s.body);
      case "for":
        if (s.init) stmt(s.init);
        return loop(s.cond, s.body, s.update);
    }
  }

  function loop(cond: Expr | undefined, body: Stmt, update?: Stmt): void {
    const start = label();
    const end = label();
    emit({ kind: "label", name: start });
    if (cond) emit({ kind: "ifFalse", cond: expr(cond), label: end });
    stmt(body);
    if (update) stmt(update);
    emit({ kind: "jump", label: start });
    emit({ kind: "label", name: end });
  }

  const { program } = checked;
  const functions = [build("<init>", program.statements)];
  for (const name of ["setup", "draw"]) {
    const f = program.functions.find((x) => x.name === name);
    if (f) functions.push(build(name, f.body.body));
  }
  return { functions, slotCount: checked.symbols.all.length };
}
