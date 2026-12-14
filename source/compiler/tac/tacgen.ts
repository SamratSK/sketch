// Phase 4: turns the checked tree into three-address code.
import type { Expr, Stmt, VarDeclStmt } from "../parser/ast.ts";
import { resolve } from "../builtins/index.ts";
import type { Checked, FunctionInfo, Ref } from "../semantic/checker.ts";
import type { Pos } from "../shared/diagnostics.ts";
import type { Op, Value } from "../shared/op.ts";
import type { Sym } from "../semantic/symbols.ts";
import type { Instr, Operand, TacFunction, TacProgram } from "./tac.ts";
import type { TokenType } from "../lexer/token.ts";
import {
  defaultValue, elementOf, isArray, isNumber, isReference, promote, splitGeneric, type Type,
} from "../shared/types.ts";

/** Operations by token, for int, float and double operands. */
const ARITHMETIC: Partial<Record<TokenType, [Op, Op, Op]>> = {
  "+": ["iadd", "fadd", "dadd"], "-": ["isub", "fsub", "dsub"], "*": ["imul", "fmul", "dmul"],
  "/": ["idiv", "fdiv", "ddiv"], "%": ["imod", "fmod", "dmod"],
};
const COMPARISON: Partial<Record<TokenType, [Op, Op]>> = {
  "<": ["ilt", "flt"], "<=": ["ile", "fle"], ">": ["igt", "fgt"], ">=": ["ige", "fge"],
  "==": ["ieq", "feq"], "!=": ["ine", "fne"],
};
const BITWISE: Partial<Record<TokenType, Op>> = {
  "&": "iand", "|": "ior", "^": "ixor", "<<": "ishl", ">>": "ishr", ">>>": "iushr",
};
const TO_STRING: Record<string, Op> = {
  int: "i2s", byte: "i2s", float: "f2s", double: "d2s", boolean: "b2s", char: "c2s", color: "k2s",
};

/** A place that can be read and written, with its parts already evaluated. */
type Place = { type: Type; read(): Operand; write(value: Operand): void };

export function generateTac(checked: Checked): TacProgram {
  let code: Instr[] = [];
  let temps = 0;
  let labels = 0;
  let locals = 0;
  let thisClass = "";
  let jumps: { break: string; continue?: string }[] = [];

  // Variables whose name is used more than once are printed as name#id.
  const names = new Map<string, number>();
  for (const s of checked.symbols.all) names.set(s.name, (names.get(s.name) ?? 0) + 1);

  const temp = (): Operand => ({ kind: "temp", id: ++temps });
  const label = () => `L${++labels}`;
  const emit = (i: Instr) => code.push(i);
  const place = (name: string) => emit({ kind: "label", name });
  const jump = (to: string) => emit({ kind: "jump", label: to });
  const variable = (s: Sym): Operand => ({
    kind: "var", slot: s.slot, global: s.global, name: names.get(s.name)! > 1 ? `${s.name}#${s.id}` : s.name,
  });
  const hidden = (name: string): Operand => ({ kind: "var", slot: locals++, global: false, name });
  const thisOperand: Operand = { kind: "var", slot: 0, global: false, name: "this" };
  const constant = (type: Type, value: Value): Operand => ({ kind: "const", type, value });
  const int = (value: number) => constant("int", value);
  const typeOf = (e: Expr) => checked.types.get(e)!;

  /** Emits an instruction that puts its result in a new temporary. */
  function into(make: (dst: Operand) => Instr): Operand {
    const dst = temp();
    emit(make(dst));
    return dst;
  }
  const unary = (op: Op, a: Operand) => into((dst) => ({ kind: "un", dst, op, a }));
  const binary = (op: Op, a: Operand, b: Operand, pos: Pos) => into((dst) => ({ kind: "bin", dst, op, a, b, pos }));

  // ---------- conversions ----------

  /** Converts a value between number types (and boolean to a number). */
  function convert(a: Operand, from: Type, to: Type): Operand {
    if (from === to || !(isNumber(to) && (isNumber(from) || from === "boolean"))) return a;
    if (to === "double") return a;
    if (to === "float") return unary(from === "double" ? "d2f" : "i2f", a);
    if (from === "float" || from === "double") a = unary("f2i", a);
    if (to === "byte") return unary("i2b", a);
    if (to === "char") return unary("i2c", a);
    return a;
  }

  /** Evaluates an expression and converts it to the wanted type. */
  function value(e: Expr, wanted: Type): Operand {
    // A whole constant stored in a byte or char was already checked to fit.
    const result = expr(e);
    return convert(result, typeOf(e), wanted);
  }

  function text(a: Operand, type: Type): Operand {
    if (type === "String" && a.kind === "const" && a.value !== null) return a;
    // A null String joins as "null", as in Java.
    return unary(TO_STRING[type] ?? "r2s", a);
  }

  /** `a op b` for already evaluated operands. */
  function operate(op: TokenType, a: Operand, ta: Type, b: Operand, tb: Type, pos: Pos): Operand {
    if (op === "+" && (ta === "String" || tb === "String")) {
      return binary("sconcat", text(a, ta), text(b, tb), pos);
    }
    if (BITWISE[op]) return binary(BITWISE[op]!, a, b, pos);
    const numbers = isNumber(ta) && isNumber(tb);
    if (numbers) {
      const type = promote(ta, tb);
      const x = convert(a, ta, type);
      const y = convert(b, tb, type);
      const ar = ARITHMETIC[op];
      if (ar) return binary(ar[type === "int" ? 0 : type === "float" ? 1 : 2], x, y, pos);
      return binary(COMPARISON[op]![type === "int" ? 0 : 1], x, y, pos);
    }
    if (ta === "String" || tb === "String") return binary(op === "==" ? "seq" : "sne", a, b, pos);
    if (isReference(ta) || ta === "null") return binary(op === "==" ? "req" : "rne", a, b, pos);
    return binary(COMPARISON[op]![0], a, b, pos); // boolean or color
  }

  // ---------- expressions ----------

  function expr(e: Expr): Operand {
    switch (e.kind) {
      case "int": return int(e.value);
      case "float": return constant(typeOf(e), typeOf(e) === "double" ? e.value : Math.fround(e.value));
      case "bool": return constant("boolean", e.value ? 1 : 0);
      case "color": return constant("color", e.value);
      case "char": return constant("char", e.value);
      case "string": return constant("String", e.value);
      case "null": return constant("null", null);
      case "this": return thisOperand;
      case "super": return thisOperand;
      case "var":
      case "field":
      case "index":
        return location(e).read();
      case "call":
      case "method":
        return call(e, true)!;
      case "unary": {
        const a = expr(e.operand);
        const t = typeOf(e);
        if (e.op === "!") return unary("not", a);
        if (e.op === "~") return unary("inot", a);
        return unary(t === "float" ? "fneg" : t === "double" ? "dneg" : "ineg", a);
      }
      case "binary": {
        if (e.op === "&&" || e.op === "||") return shortCircuit(e.op, e.left, e.right);
        let a = expr(e.left);
        if (changesVariables(e.right)) a = stable(a);
        const b = expr(e.right);
        return operate(e.op, a, typeOf(e.left), b, typeOf(e.right), e.pos);
      }
      case "ternary": {
        const dst = temp();
        const orElse = label();
        const end = label();
        emit({ kind: "ifFalse", cond: expr(e.cond), label: orElse });
        emit({ kind: "copy", dst, src: value(e.then, typeOf(e)) });
        jump(end);
        place(orElse);
        emit({ kind: "copy", dst, src: value(e.orElse, typeOf(e)) });
        place(end);
        return dst;
      }
      case "incdec": {
        const target = location(e.target);
        let old = target.read();
        // Keep the old value: the variable itself is about to change.
        if (!e.prefix) old = stable(old);
        const t = target.type;
        const wide = promote(t, "int");
        const op = ARITHMETIC[e.op === "++" ? "+" : "-"]![wide === "int" ? 0 : wide === "float" ? 1 : 2];
        const one = constant(wide, 1);
        const updated = convert(binary(op, old, one, e.pos), wide, t);
        target.write(updated);
        return e.prefix ? updated : old;
      }
      case "newObject": return newObject(e);
      case "newArray": {
        const sizes = evaluate(e.sizes, e.sizes.map(() => "int"));
        return into((dst) => ({ kind: "newarray", dst, type: typeOf(e), sizes, pos: e.pos }));
      }
      case "arrayLit": {
        const element = elementOf(typeOf(e));
        const elements = evaluate(e.elements, e.elements.map(() => element));
        return into((dst) => ({ kind: "arraylit", dst, elements }));
      }
    }
  }

  /** Copies a variable's value, for when the variable may change before it is used. */
  function stable(a: Operand): Operand {
    return a.kind === "var" ? into((dst) => ({ kind: "copy", dst, src: a })) : a;
  }

  /**
   * A variable, field or array element, with the object and index evaluated
   * once. `protect` is set when what runs next may change variables.
   */
  function location(e: Expr, protect = false): Place {
    const type = typeOf(e);
    if (e.kind === "index") {
      let array = expr(e.object);
      if (protect || changesVariables(e.index)) array = stable(array);
      let index = expr(e.index);
      if (protect) index = stable(index);
      return {
        type,
        read: () => into((dst) => ({ kind: "aload", dst, array, index, pos: e.pos })),
        write: (v) => emit({ kind: "astore", array, index, value: v, pos: e.pos }),
      };
    }
    const ref = checked.refs.get(e)!;
    if (ref.kind === "var") {
      const v = variable(ref.sym);
      return { type, read: () => v, write: (src) => emit({ kind: "copy", dst: v, src }) };
    }
    if (ref.kind === "field") {
      let object = e.kind === "field" ? expr(e.object) : thisOperand;
      if (protect) object = stable(object);
      const field = { object, field: ref.field.index, name: ref.field.name, pos: e.pos };
      return {
        type,
        read: () => into((dst) => ({ kind: "getfield", dst, ...field })),
        write: (v) => emit({ kind: "putfield", ...field, value: v }),
      };
    }
    return { type, read: () => system(ref, e), write: () => {} };
  }

  /** Constants, array.length and system variables such as width. */
  function system(ref: Exclude<Ref, { kind: "var" | "field" }>, e: Expr): Operand {
    if (ref.kind === "const") return constant(ref.type, ref.value);
    if (ref.kind === "system") return into((dst) => ({ kind: "call", dst, fn: ref.fn, pos: e.pos }));
    if (ref.kind === "property") {
      emit({ kind: "param", value: expr((e as Extract<Expr, { kind: "field" }>).object) });
      return into((dst) => ({ kind: "call", dst, fn: ref.fn, pos: e.pos }));
    }
    const array = expr((e as Extract<Expr, { kind: "field" }>).object);
    const fn = resolve("array.length", [typeOf((e as Extract<Expr, { kind: "field" }>).object)])!;
    emit({ kind: "param", value: array });
    return into((dst) => ({ kind: "call", dst, fn, pos: e.pos }));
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
      jump(end);
      place(evaluateRight);
    }
    emit({ kind: "copy", dst, src: expr(right) });
    place(end);
    return dst;
  }

  /** Arguments are evaluated left to right, keeping the values they had then. */
  function evaluate(list: Expr[], wanted: Type[]): Operand[] {
    const later = (from: number) => list.slice(from).some(changesVariables);
    return list.map((a, i) => {
      const v = value(a, wanted[i]!);
      return later(i + 1) ? stable(v) : v;
    });
  }

  function changesVariables(e: Expr): boolean {
    if (e.kind === "incdec" || e.kind === "newObject") return true;
    if (e.kind === "call" || e.kind === "method") {
      const kind = checked.calls.get(e)?.kind;
      if (kind !== "builtin" && kind !== "cast") return true;
    }
    return Object.values(e).some((child) =>
      Array.isArray(child) ? child.some(changesVariables) : !!child && typeof child === "object" && "kind" in child && changesVariables(child),
    );
  }

  function call(e: Extract<Expr, { kind: "call" | "method" }>, wantResult: boolean): Operand | undefined {
    const callee = checked.calls.get(e)!;
    if (callee.kind === "cast") {
      const arg = e.args[0]!;
      const from = typeOf(arg);
      const a = expr(arg);
      return callee.to === "boolean" ? a : convert(a, from, callee.to);
    }

    const operands: Expr[] = [...e.args];
    const wanted = callee.kind === "builtin" ? [...callee.fn.params] : [...callee.params];
    let withThis = false;
    if (e.kind === "method" && (callee.kind === "virtual" || (callee.kind === "builtin" && callee.receiver) || e.object.kind === "super")) {
      operands.unshift(e.object);
      if (callee.kind !== "builtin") wanted.unshift(typeOf(e.object));
      withThis = true;
    }
    // An unqualified call to a method of this class uses `this`.
    const implicitThis = e.kind === "call" && (callee.kind === "virtual" || callee.kind === "direct");

    let args: Operand[];
    if (withThis && e.kind === "method" && e.object.kind === "super") {
      args = [thisOperand, ...evaluate(e.args, callee.kind === "builtin" ? [] : callee.params)];
    } else {
      args = evaluate(operands, wanted);
      if (implicitThis) args.unshift(thisOperand);
    }
    for (const a of args) emit({ kind: "param", value: a });

    const result = callee.kind === "builtin" ? callee.fn.result : callee.result;
    const returns = result !== "void";
    const dst = wantResult && returns ? temp() : undefined;
    const shared = { dst, argc: args.length, returns, pos: e.pos };
    if (callee.kind === "builtin") emit({ kind: "call", dst, fn: callee.fn, pos: e.pos });
    else if (callee.kind === "virtual") emit({ kind: "virtual", key: callee.key, ...shared });
    else emit({ kind: "invoke", label: callee.label, ...shared });
    return dst;
  }

  function newObject(e: Extract<Expr, { kind: "newObject" }>): Operand {
    const type = typeOf(e);
    const base = splitGeneric(type).base;
    if (base === "ArrayList" || base === "HashMap") return into((dst) => ({ kind: "new", dst, className: base }));
    const object = into((dst) => ({ kind: "new", dst, className: type }));
    const chosen = checked.calls.get(e);
    if (chosen?.kind === "direct") run(chosen.label, [object, ...evaluate(e.args, chosen.params)], e.pos);
    else run(defaultConstructor(type), [object], e.pos);
    return object;
  }

  /** Calls one of our functions that returns nothing. */
  function run(label: string, args: Operand[], pos: Pos): void {
    for (const a of args) emit({ kind: "param", value: a });
    emit({ kind: "invoke", label, argc: args.length, returns: false, pos });
  }

  /** The constructor without arguments; classes that declare none get one made for them. */
  function defaultConstructor(className: string): string {
    const declared = checked.classes.get(className)!.constructors.find((m) => m.params.length === 0);
    return declared?.label ?? `${className}.new()`;
  }

  // ---------- statements ----------

  function declare(s: VarDeclStmt, src?: Operand): void {
    const ref = checked.refs.get(s) as Extract<Ref, { kind: "var" }>;
    const type = ref.sym.type;
    src ??= s.init ? value(s.init, type) : constant(isReference(type) ? "null" : type, defaultValue(type));
    emit({ kind: "copy", dst: variable(ref.sym), src });
  }

  function loop(parts: { cond?: () => Operand; body: () => void; update?: () => void }): void {
    const start = label();
    const end = label();
    const next = label();
    place(start);
    if (parts.cond) emit({ kind: "ifFalse", cond: parts.cond(), label: end });
    jumps.push({ break: end, continue: next });
    parts.body();
    jumps.pop();
    // The label is only needed if the body uses `continue`.
    if (code.some((i) => i.kind === "jump" && i.label === next)) place(next);
    parts.update?.();
    jump(start);
    place(end);
  }

  function stmt(s: Stmt): void {
    switch (s.kind) {
      case "varDecl":
        return declare(s);
      case "assign": {
        const changes = changesVariables(s.value);
        const target = location(s.target, changes);
        if (s.op === "=") return target.write(value(s.value, target.type));
        const op = s.op.slice(0, -1) as TokenType;
        let old = target.read();
        if (changes) old = stable(old);
        const from = typeOf(s.value);
        const right = expr(s.value);
        if (target.type === "boolean") return target.write(binary(BITWISE[op]!, old, right, s.pos));
        const result = operate(op, old, target.type, right, from, s.pos);
        const resultType = target.type === "String" ? "String" : BITWISE[op] ? "int" : promote(target.type, from);
        return target.write(convert(result, resultType, target.type));
      }
      case "exprStmt": {
        const e = s.expr;
        if (e.kind === "call" && e.name === "super") {
          // super(...) is the start of a constructor: parent first, then our fields.
          const callee = checked.calls.get(e);
          if (callee?.kind === "direct") run(callee.label, [thisOperand, ...evaluate(e.args, callee.params)], e.pos);
          else runSuper(thisClass);
          return run(`${thisClass}.fields`, [thisOperand], e.pos);
        }
        if (e.kind === "call" || e.kind === "method") return void call(e, false);
        return void expr(e);
      }
      case "block":
        return s.body.forEach(stmt);
      case "if": {
        const orElse = label();
        emit({ kind: "ifFalse", cond: expr(s.cond), label: orElse });
        stmt(s.then);
        if (!s.orElse) return void place(orElse);
        const end = label();
        jump(end);
        place(orElse);
        stmt(s.orElse);
        return void place(end);
      }
      case "while":
        return loop({ cond: () => expr(s.cond), body: () => stmt(s.body) });
      case "for": {
        s.init.forEach(stmt);
        const cond = s.cond;
        return loop({ cond: cond && (() => expr(cond)), body: () => stmt(s.body), update: () => s.update.forEach(stmt) });
      }
      case "foreach":
        return forEach(s);
      case "return": {
        const result = s.value ? value(s.value, currentResult) : undefined;
        return void emit({ kind: "ret", value: result });
      }
      case "break":
        return void jump(jumps[jumps.length - 1]!.break);
      case "continue":
        return void jump([...jumps].reverse().find((j) => j.continue)!.continue!);
      case "switch":
        return switchStmt(s);
    }
  }

  function forEach(s: Extract<Stmt, { kind: "foreach" }>): void {
    const type = typeOf(s.list);
    const list = hidden("$list");
    const index = hidden("$index");
    emit({ kind: "copy", dst: list, src: expr(s.list) });
    emit({ kind: "copy", dst: index, src: int(0) });
    const isList = !isArray(type);
    const element = isList ? splitGeneric(type).args[0]! : elementOf(type);
    const builtin = (name: string, args: Operand[], types: Type[]) => {
      for (const a of args) emit({ kind: "param", value: a });
      return into((dst) => ({ kind: "call", dst, fn: resolve(name, types)!, pos: s.pos }));
    };
    loop({
      cond: () => {
        const size = builtin(isList ? "ArrayList.size" : "array.length", [list], [type]);
        return binary("ilt", index, size, s.pos);
      },
      body: () => {
        const item = isList
          ? builtin("ArrayList.get", [list, index], [type, "int"])
          : into((dst) => ({ kind: "aload", dst, array: list, index, pos: s.pos }));
        const ref = checked.refs.get(s.item) as Extract<Ref, { kind: "var" }>;
        declare(s.item, convert(item, element, ref.sym.type));
        stmt(s.body);
      },
      update: () => emit({ kind: "copy", dst: index, src: binary("iadd", index, int(1), s.pos) }),
    });
  }

  function switchStmt(s: Extract<Stmt, { kind: "switch" }>): void {
    const type = typeOf(s.value);
    let subject = expr(s.value);
    if (subject.kind === "var") {
      const src = subject;
      subject = into((dst) => ({ kind: "copy", dst, src }));
    }
    const end = label();
    const bodies = s.cases.map(() => label());
    let fallback = end;
    // First the tests, which jump to the matching body.
    s.cases.forEach((group, i) => {
      for (const v of group.values) {
        if (v === "default") {
          fallback = bodies[i]!;
          continue;
        }
        const differs = binary(type === "String" ? "sne" : "ine", subject, expr(v), v.pos);
        emit({ kind: "ifFalse", cond: differs, label: bodies[i]! });
      }
    });
    jump(fallback);
    // Then the bodies in order, so one falls into the next without `break`.
    jumps.push({ break: end });
    s.cases.forEach((group, i) => {
      place(bodies[i]!);
      group.body.forEach(stmt);
    });
    jumps.pop();
    place(end);
  }

  // ---------- functions ----------

  let currentResult: Type = "void";

  function build(name: string, info: Omit<FunctionInfo, "label">, result: Type, body: () => void): TacFunction {
    code = [];
    temps = 0;
    jumps = [];
    locals = info.locals;
    currentResult = result;
    thisClass = info.className ?? "";
    body();
    emit({ kind: "ret" });
    const params = info.params.length + (info.className ? 1 : 0);
    return { name, params, locals, temps, code, library: info.library };
  }

  const { program } = checked;
  const functions = [
    build("<init>", { params: [], locals: checked.initLocals, result: "void" }, "void", () => program.statements.forEach(stmt)),
  ];
  for (const info of checked.functions) {
    functions.push(
      build(info.label, info, info.result, () => {
        if (info.decl) {
          const first = info.decl.body.body[0];
          const callsSuper = first?.kind === "exprStmt" && first.expr.kind === "call" && first.expr.name === "super";
          if (info.isConstructor && !callsSuper) startObject(info.className!);
          return info.decl.body.body.forEach(stmt);
        }
        const c = checked.classes.get(info.className!)!;
        for (const field of c.decl.fields) {
          if (!field.init) continue;
          const f = c.fields.get(field.name)!;
          const v = value(field.init, f.type);
          emit({ kind: "putfield", object: thisOperand, value: v, field: f.index, name: f.name, pos: field.pos });
        }
      }),
    );
  }

  /** What a constructor without super(...) does first. */
  function startObject(className: string): void {
    runSuper(className);
    run(`${className}.fields`, [thisOperand], checked.classes.get(className)!.decl.pos);
  }

  function runSuper(className: string): void {
    const c = checked.classes.get(className)!;
    if (c.superName) run(defaultConstructor(c.superName), [thisOperand], c.decl.pos);
  }

  for (const c of checked.classes.values()) {
    if (c.constructors.length > 0) continue;
    const info = { params: [], locals: 1, result: "void", className: c.name, library: c.decl.library };
    functions.push(build(`${c.name}.new()`, info, "void", () => startObject(c.name)));
  }

  const classes = [...checked.classes.values()].map((c) => ({ name: c.name, fieldTypes: c.fieldTypes, vtable: c.vtable }));
  return { functions, globals: checked.symbols.globalTypes, classes };
}
