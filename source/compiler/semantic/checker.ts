// Phase 3: declaration, scope and type checking. Builds the symbol table and
// records, for later phases, what every name and call refers to.
import type {
  ArrayLitExpr, CallExpr, Expr, Func, MethodExpr, NewObjectExpr, Program, Stmt, VarDeclStmt,
} from "../parser/ast.ts";
import { type Builtin, constants, exists, properties, resolve, signatures, variables } from "../builtins/index.ts";
import { type ClassInfo, type Classes, classTable, type FieldInfo, type MethodInfo, signature } from "./classes.ts";
import type { Diagnostics, Pos } from "../shared/diagnostics.ts";
import { type Sym, Symbols } from "./symbols.ts";
import type { TokenType } from "../lexer/token.ts";
import {
  conversionCost, elementOf, isArray, isInteger, isNumber, isReference, PRIMITIVES, promote, splitGeneric, type Type,
} from "../shared/types.ts";

export type Ref =
  | { kind: "var"; sym: Sym }
  | { kind: "field"; field: FieldInfo; implicit: boolean } // implicit: a field of `this`
  | { kind: "length" } // array.length
  | { kind: "property"; fn: Builtin } // image.width
  | { kind: "const"; type: Type; value: number }
  | { kind: "system"; fn: Builtin }; // width, mouseX, ...

export type Callee =
  | { kind: "builtin"; fn: Builtin; receiver: boolean } // receiver: the object is the first argument
  | { kind: "function"; label: string; params: Type[]; result: Type } // a function or static method
  | { kind: "direct"; label: string; params: Type[]; result: Type } // super(...) and super.method()
  | { kind: "virtual"; key: string; label: string; params: Type[]; result: Type } // chosen by the object's class
  | { kind: "cast"; to: Type };

export type FunctionInfo = {
  label: string;
  decl?: Func;
  className?: string; // set when the function has a `this`
  params: Sym[];
  locals: number; // frame slots used by parameters and local variables
  result: Type;
  isConstructor?: boolean;
  library?: boolean;
};

export type Checked = {
  program: Program;
  symbols: Symbols;
  types: Map<Expr, Type>; // type of every expression
  refs: Map<Expr | VarDeclStmt, Ref>; // what each name means
  calls: Map<Expr, Callee>; // what each call runs; also constructors for `new`
  classes: Classes["classes"];
  functions: FunctionInfo[]; // everything with code, except the top level
  initLocals: number; // local slots of the top level
};

/** Functions the system calls; their parameter types are fixed. */
export const CALLBACKS: Record<string, Type[]> = {
  setup: [], draw: [],
  mousePressed: [], mouseReleased: [], mouseClicked: [], mouseMoved: [], mouseDragged: [], mouseWheel: ["float"],
  keyPressed: [], keyReleased: [], keyTyped: [],
};

export function check(program: Program, diags: Diagnostics): Checked {
  const symbols = new Symbols();
  const table = classTable(program.classes, diags);
  const { classes, distance, methodsNamed } = table;
  const result: Checked = {
    program, symbols, types: new Map(), refs: new Map(), calls: new Map(),
    classes, functions: [], initLocals: 0,
  };
  const error = (pos: Pos, message: string): "error" => {
    diags.add("semantic", pos, message);
    return "error";
  };

  // The function whose body is being checked.
  let currentClass: ClassInfo | undefined;
  let inStatic = false;
  let inConstructor = false;
  let returnType: Type | undefined; // undefined at the top level
  let loops = 0;
  let switches = 0;

  const resolveType = (type: Type, pos: Pos): Type => table.normalise(type) ?? error(pos, `unknown type '${type}'`);
  const valueType = (type: Type, pos: Pos): Type =>
    type === "void" ? error(pos, "a variable cannot be void") : resolveType(type, pos);
  const costOf = (to: Type, from: Type) => conversionCost(to, from, distance);
  const assignable = (to: Type, from: Type) => costOf(to, from) < Infinity;

  // ---------- signatures ----------

  function methodInfo(f: Func, label: string, isStatic = false): MethodInfo {
    const params = f.params.map((p) => valueType(p.type, p.pos));
    const key = signature(f.name, params);
    return { name: f.name, key, label, params, result: resolveType(f.returnType, f.pos), isStatic, decl: f };
  }

  for (const c of table.ordered) {
    const parent = c.superName ? classes.get(c.superName)! : undefined;
    if (parent) {
      c.fields = new Map(parent.fields);
      c.fieldTypes = [...parent.fieldTypes];
      c.vtable = new Map(parent.vtable);
    }
    for (const field of c.decl.fields) {
      const type = valueType(field.type, field.pos);
      const inherited = c.fields.get(field.name);
      if (inherited && !parent?.fields.has(field.name)) error(field.pos, `field '${field.name}' is declared twice`);
      c.fields.set(field.name, { name: field.name, type, index: c.fieldTypes.push(type) - 1, final: !!field.final });
    }
    for (const f of c.decl.methods) {
      const info = methodInfo(f, "", f.isStatic);
      info.label = `${c.name}.${info.key}`;
      if (c.methods.some((m) => m.key === info.key)) error(f.pos, `method ${info.key} is declared twice`);
      const overridden = parent && methodsNamed(parent.name, f.name).find((m) => m.key === info.key);
      if (overridden && (overridden.result !== info.result || overridden.isStatic !== info.isStatic)) {
        error(f.pos, `${info.key} must match the ${overridden.result} method it overrides`);
      }
      c.methods.push(info);
      if (!info.isStatic) c.vtable.set(info.key, info.label);
    }
    if (c.decl.constructors.length === 0 && parent && parent.constructors.length > 0 &&
        !parent.constructors.some((m) => m.params.length === 0)) {
      error(c.decl.pos, `${c.name} needs a constructor that calls super(...): ${parent.name} requires arguments`);
    }
    for (const f of c.decl.constructors) {
      const info = methodInfo(f, "");
      info.label = `${c.name}.new(${info.params.join(",")})`;
      if (c.constructors.some((m) => m.key === info.key)) error(f.pos, `this constructor is declared twice`);
      c.constructors.push(info);
    }
  }

  const globals = new Map<string, MethodInfo[]>();
  for (const f of program.functions) {
    const info = methodInfo(f, f.name);
    const same = globals.get(f.name) ?? [];
    if (f.name in CALLBACKS) {
      const wanted = CALLBACKS[f.name]!;
      const plain = f.name === "mouseWheel" && info.params.length === 0; // the amount is optional
      if (info.result !== "void" || (info.params.join() !== wanted.join() && !plain)) {
        error(f.pos, `${f.name} must be declared as void ${f.name}(${wanted.join(", ")})`);
      }
      if (same.length > 0) error(f.pos, `'${f.name}' is declared twice`);
    } else if (same.some((m) => m.key === info.key)) error(f.pos, `function ${info.key} is declared twice`);
    globals.set(f.name, [...same, info]);
  }
  for (const list of globals.values()) if (list.length > 1) for (const f of list) f.label = f.key;

  if (program.functions.some((f) => f.name in CALLBACKS)) {
    const loose = program.statements.find((s) => s.kind !== "varDecl");
    if (loose) {
      error(loose.pos, "cannot mix statements outside functions with setup()/draw(); move this into a function");
    }
  }

  // ---------- bodies ----------

  // The top level first, so every global exists before any function body is checked.
  program.statements.forEach(stmt);
  result.initLocals = symbols.localCount;

  for (const list of globals.values()) for (const f of list) body(f.decl, f.label, f.result, undefined);

  for (const c of table.ordered) {
    symbols.library = !!c.decl.library;
    fieldInitialisers(c);
    for (const m of c.methods) body(m.decl, m.label, m.result, c, m.isStatic);
    for (const m of c.constructors) body(m.decl, m.label, "void", c, false, true);
  }
  return result;

  /** Field initialisers become a function that runs when an object is made. */
  function fieldInitialisers(c: ClassInfo): void {
    currentClass = c;
    inStatic = false;
    inConstructor = true; // initialisers may set final fields
    returnType = "void";
    symbols.localCount = 1; // slot 0 holds `this`
    symbols.enter(`${c.name}.fields`);
    for (const field of c.decl.fields) {
      const info = c.fields.get(field.name)!;
      if (field.init) checkAssign(info.type, field.init, field.pos, `field '${field.name}'`);
    }
    symbols.exit();
    result.functions.push({
      label: `${c.name}.fields`, className: c.name, params: [], locals: symbols.localCount, result: "void",
      library: c.decl.library,
    });
    currentClass = undefined;
  }

  function body(f: Func, label: string, result_: Type, c?: ClassInfo, isStatic = false, isConstructor = false): void {
    currentClass = c;
    inStatic = isStatic;
    inConstructor = isConstructor;
    returnType = result_;
    const hasThis = !!c && !isStatic;
    symbols.localCount = hasThis ? 1 : 0;
    symbols.enter(label);
    const params: Sym[] = [];
    for (const p of f.params) {
      const sym = symbols.declare(p.name, table.normalise(p.type) ?? "error", p.pos);
      if (sym) params.push(sym);
      else error(p.pos, `parameter '${p.name}' is declared twice`);
    }
    if (isConstructor) constructorStart(f, c!);
    else f.body.body.forEach(stmt);
    symbols.exit();
    if (result_ !== "void" && result_ !== "error" && !returns(f.body)) {
      error(f.pos, `'${f.name}' must return a ${result_} on every path`);
    }
    result.functions.push({
      label, decl: f, className: hasThis ? c!.name : undefined, params, locals: symbols.localCount,
      result: result_, isConstructor,
      library: c?.decl.library,
    });
    currentClass = undefined;
    returnType = undefined;
  }

  /** A constructor may start with super(...); otherwise super() is implied. */
  function constructorStart(f: Func, c: ClassInfo): void {
    const [first, ...rest] = f.body.body;
    const explicit = first?.kind === "exprStmt" && first.expr.kind === "call" && first.expr.name === "super";
    if (explicit) {
      superConstructor(first.expr as CallExpr, c);
      rest.forEach(stmt);
      return;
    }
    const parent = c.superName ? classes.get(c.superName)! : undefined;
    if (parent && parent.constructors.length > 0 && !parent.constructors.some((m) => m.params.length === 0)) {
      error(f.pos, `start with super(...): ${parent.name} has no constructor without arguments`);
    }
    f.body.body.forEach(stmt);
  }

  function superConstructor(call: CallExpr, c: ClassInfo): void {
    result.types.set(call, "void");
    const args = call.args.map((a) => expr(a));
    const parent = c.superName ? classes.get(c.superName)! : undefined;
    if (!parent) return void error(call.pos, `${c.name} has no superclass`);
    if (parent.constructors.length === 0 && args.length === 0) return;
    const chosen = pick(parent.constructors, args);
    if (!chosen) return void (args.includes("error") || error(call.pos, `no constructor of ${parent.name} takes (${args.join(", ")})`));
    result.calls.set(call, { kind: "direct", label: chosen.label, params: chosen.params, result: "void" });
  }

  /** Whether running this statement always ends in `return`. */
  function returns(s: Stmt): boolean {
    switch (s.kind) {
      case "return": return true;
      case "block": return s.body.some(returns);
      case "if": return !!s.orElse && returns(s.then) && returns(s.orElse);
      case "while": return s.cond.kind === "bool" && s.cond.value && !breaks(s.body);
      case "for": return !s.cond && !breaks(s.body);
      case "switch": {
        const last = s.cases[s.cases.length - 1];
        return s.cases.some((c) => c.values.includes("default")) && !s.cases.some((c) => c.body.some(breaks)) &&
          !!last && last.body.some(returns);
      }
      default: return false;
    }
  }

  /** Whether a `break` here leaves the surrounding loop or switch. */
  function breaks(s: Stmt): boolean {
    if (s.kind === "break") return true;
    if (s.kind === "block") return s.body.some(breaks);
    if (s.kind === "if") return breaks(s.then) || (!!s.orElse && breaks(s.orElse));
    return false;
  }

  // ---------- statements ----------

  function scoped(name: string, run: () => void): void {
    symbols.enter(name);
    run();
    symbols.exit();
  }

  function loopBody(s: Stmt): void {
    loops++;
    scoped("loop", () => stmt(s));
    loops--;
  }

  function condition(e: Expr): void {
    const t = expr(e);
    if (t !== "boolean" && t !== "error") error(e.pos, `a condition must be boolean, not ${t}`);
  }

  function declare(s: VarDeclStmt, type: Type): void {
    const sym = symbols.declare(s.name, type, s.pos, s.final);
    if (sym) result.refs.set(s, { kind: "var", sym });
    else error(s.pos, `'${s.name}' is already declared in this scope`);
  }

  function stmt(s: Stmt): void {
    switch (s.kind) {
      case "varDecl": {
        const type = valueType(s.type, s.pos);
        // The initialiser is checked first, so `int a = a;` is an error.
        if (s.init) checkAssign(type, s.init, s.pos, `'${s.name}'`);
        declare(s, type);
        return;
      }
      case "assign":
        return assignment(s.target, s.op, s.value, s.pos);
      case "exprStmt":
        if (s.expr.kind === "call" && s.expr.name === "super") {
          return void error(s.pos, "super(...) must be the first statement of a constructor");
        }
        expr(s.expr, undefined, true);
        return;
      case "block":
        return scoped("block", () => s.body.forEach(stmt));
      case "if":
        condition(s.cond);
        scoped("if", () => stmt(s.then));
        if (s.orElse) scoped("else", () => stmt(s.orElse!));
        return;
      case "while":
        condition(s.cond);
        return loopBody(s.body);
      case "for":
        return scoped("for", () => {
          s.init.forEach(stmt);
          if (s.cond) condition(s.cond);
          s.update.forEach(stmt);
          loopBody(s.body);
        });
      case "foreach":
        return scoped("for", () => {
          const list = expr(s.list);
          const type = valueType(s.item.type, s.item.pos);
          const { base, args } = splitGeneric(list);
          const element = isArray(list) ? elementOf(list) : base === "ArrayList" ? args[0] : undefined;
          if (!element) {
            if (list !== "error") error(s.list.pos, `cannot loop over ${list}; use an array or an ArrayList`);
          } else if (!assignable(type, element)) error(s.item.pos, `cannot assign ${element} to ${type} '${s.item.name}'`);
          declare(s.item, type);
          loopBody(s.body);
        });
      case "return": {
        const type = s.value ? expr(s.value, returnType) : undefined;
        if (returnType === undefined) return void error(s.pos, "'return' is only allowed inside a function");
        if (returnType === "void") {
          if (s.value) error(s.pos, "a void function cannot return a value");
        } else if (!s.value) error(s.pos, `return needs a ${returnType} value`);
        else if (!assignable(returnType, type!) && !fits(returnType, s.value)) {
          error(s.pos, `cannot return ${type} from a ${returnType} function`);
        }
        return;
      }
      case "break":
        if (loops === 0 && switches === 0) error(s.pos, "'break' is only allowed in a loop or switch");
        return;
      case "continue":
        if (loops === 0) error(s.pos, "'continue' is only allowed in a loop");
        return;
      case "switch":
        return switchStmt(s);
    }
  }

  function switchStmt(s: Extract<Stmt, { kind: "switch" }>): void {
    const type = expr(s.value);
    if (!["int", "char", "byte", "String", "error"].includes(type)) {
      error(s.value.pos, `switch needs an int, char or String, not ${type}`);
    }
    const seen = new Set<unknown>();
    switches++;
    scoped("switch", () => {
      for (const group of s.cases) {
        for (const value of group.values) {
          if (value === "default") {
            if (seen.has("default")) error(group.pos, "'default' appears twice");
            seen.add("default");
            continue;
          }
          const found = expr(value);
          const literal = constantValue(value);
          if (literal === undefined) error(value.pos, "a case needs a literal value");
          else if (type !== "error" && (type === "String") !== (found === "String")) {
            error(value.pos, `a ${found} case does not match a ${type} switch`);
          } else if (seen.has(literal)) error(value.pos, `case ${literal} appears twice`);
          seen.add(literal);
        }
        group.body.forEach(stmt);
      }
    });
    switches--;
  }

  function constantValue(e: Expr): number | string | undefined {
    if (e.kind === "int" || e.kind === "char" || e.kind === "string") return e.value;
    if (e.kind === "unary" && e.op === "-" && e.operand.kind === "int") return -e.operand.value;
    return undefined;
  }

  // ---------- assignment ----------

  /** A small whole constant may be stored in a byte or char, as in Java. */
  function fits(type: Type, e: Expr): boolean {
    const value = constantValue(e);
    if (typeof value !== "number") return false;
    if (type === "byte") return value >= -128 && value <= 127;
    return type === "char" && value >= 0 && value <= 65535;
  }

  function checkAssign(to: Type, value: Expr, pos: Pos, what: string): void {
    const from = expr(value, to);
    if (!assignable(to, from) && !fits(to, value)) error(pos, `cannot assign ${from} to ${to} ${what}`);
  }

  /** The type of something that can be assigned to, or "error". */
  function lvalue(target: Expr, pos: Pos): Type {
    const type = expr(target);
    if (type === "error") return type;
    if (target.kind === "index") return type;
    if (target.kind !== "var" && target.kind !== "field") return error(pos, "only a variable, field or array element can be assigned");
    const ref = result.refs.get(target)!;
    if (ref.kind === "var" && ref.sym.final) return error(pos, `'${ref.sym.name}' is final and cannot change`);
    if (ref.kind === "field") {
      const ownThis = ref.implicit || (target.kind === "field" && target.object.kind === "this");
      if (ref.field.final && !(inConstructor && ownThis)) return error(pos, `field '${ref.field.name}' is final`);
    }
    if (ref.kind === "const" || ref.kind === "system") return error(pos, "this name is built in and cannot be assigned");
    if (ref.kind === "length") return error(pos, "the length of an array cannot change");
    if (ref.kind === "property") return error(pos, "this value cannot be assigned");
    return type;
  }

  function assignment(target: Expr, op: TokenType, value: Expr, pos: Pos): void {
    const to = lvalue(target, pos);
    if (op === "=") return checkAssign(to, value, pos, target.kind === "var" ? `'${target.name}'` : "target");
    const from = expr(value);
    if (to === "error" || from === "error") return;
    const base = op.slice(0, -1) as TokenType;
    // A compound assignment converts the result back to the target's type.
    const ok =
      (base === "+" && to === "String" && from !== "void") ||
      (["+", "-", "*", "/", "%"].includes(base) && isNumber(to) && isNumber(from)) ||
      (["&", "|", "^"].includes(base) && ((to === "boolean" && from === "boolean") || (isInteger(to) && isInteger(from)))) ||
      (["<<", ">>", ">>>"].includes(base) && isInteger(to) && isInteger(from));
    if (!ok) error(pos, `operator '${op}' cannot be used on ${to} and ${from}`);
  }

  // ---------- expressions ----------

  /** `expected` guides literals, `new ArrayList()` and `{...}`. */
  function expr(e: Expr, expected?: Type, allowVoid = false): Type {
    let type = typeOf(e, expected);
    if (type === "void" && !allowVoid) type = error(e.pos, `'${"name" in e ? e.name : "this call"}' does not return a value`);
    result.types.set(e, type);
    return type;
  }

  function typeOf(e: Expr, expected?: Type): Type {
    switch (e.kind) {
      case "int": return "int";
      case "float": return expected === "double" ? "double" : "float";
      case "bool": return "boolean";
      case "color": return "color";
      case "char": return "char";
      case "string": return "String";
      case "null": return "null";
      case "this":
        return currentClass && !inStatic ? currentClass.name : error(e.pos, "'this' is only allowed in a method");
      case "super": return error(e.pos, "'super' must be followed by a method name or (");
      case "var": return name(e);
      case "call": return call(e);
      case "method": return methodCall(e);
      case "field": return field(e);
      case "index": {
        const object = expr(e.object);
        const index = expr(e.index);
        if (index !== "error" && !isInteger(index)) error(e.index.pos, `an index must be an int, not ${index}`);
        if (isArray(object)) return elementOf(object);
        return object === "error" ? object : error(e.pos, `${object} is not an array`);
      }
      case "newObject": return newObject(e, expected);
      case "newArray": {
        for (const size of e.sizes) {
          const t = expr(size);
          if (t !== "error" && !isInteger(t)) error(size.pos, `an array size must be an int, not ${t}`);
        }
        return resolveType(e.type, e.pos);
      }
      case "arrayLit": return arrayLiteral(e, expected);
      case "incdec": {
        const t = lvalue(e.target, e.pos);
        return t === "error" || isNumber(t) ? t : error(e.pos, `'${e.op}' needs a number, not ${t}`);
      }
      case "unary": {
        const t = expr(e.operand);
        if (t === "error") return t;
        if (e.op === "!" && t === "boolean") return t;
        if (e.op === "-" && isNumber(t)) return promote(t, "int");
        if (e.op === "~" && isInteger(t)) return "int";
        return error(e.pos, `operator '${e.op}' cannot be used on ${t}`);
      }
      case "binary": return binary(e);
      case "ternary": {
        condition(e.cond);
        const a = expr(e.then, expected);
        const b = expr(e.orElse, expected);
        if (a === "error" || b === "error") return "error";
        if (a === b) return a;
        if (isNumber(a) && isNumber(b)) return promote(a, b);
        if (assignable(a, b)) return a;
        if (assignable(b, a)) return b;
        if (expected && assignable(expected, a) && assignable(expected, b)) return expected;
        return error(e.pos, `the two choices have different types, ${a} and ${b}`);
      }
    }
  }

  function binary(e: Extract<Expr, { kind: "binary" }>): Type {
    const a = expr(e.left);
    const b = expr(e.right);
    if (a === "error" || b === "error") return "error";
    const numbers = isNumber(a) && isNumber(b);
    const integers = isInteger(a) && isInteger(b);
    const booleans = a === "boolean" && b === "boolean";
    const printable = (t: Type) => PRIMITIVES.includes(t) || t === "String" || t === "null";
    switch (e.op) {
      case "&&":
      case "||":
        if (booleans) return "boolean";
        break;
      case "&":
      case "|":
      case "^":
        if (booleans) return "boolean";
        if (integers) return "int";
        break;
      case "<<":
      case ">>":
      case ">>>":
        if (integers) return "int";
        break;
      case "==":
      case "!=":
        if (numbers || (a === b && a !== "void")) return "boolean";
        if ((isReference(a) || a === "null") && (isReference(b) || b === "null") && (assignable(a, b) || assignable(b, a))) {
          return "boolean";
        }
        break;
      case "<":
      case "<=":
      case ">":
      case ">=":
        if (numbers) return "boolean";
        break;
      case "+":
        if ((a === "String" && printable(b)) || (b === "String" && printable(a))) return "String";
      // falls through
      default:
        if (numbers) return promote(a, b);
    }
    return error(e.pos, `operator '${e.op}' cannot be used on ${a} and ${b}`);
  }

  function name(e: Extract<Expr, { kind: "var" }>): Type {
    const found = (ref: Ref, type: Type) => {
      result.refs.set(e, ref);
      return type;
    };
    const local = symbols.lookupLocal(e.name);
    if (local) return found({ kind: "var", sym: local }, local.type);
    const field = currentClass?.fields.get(e.name);
    if (field) {
      if (inStatic) return error(e.pos, `a static method cannot use the field '${e.name}'`);
      return found({ kind: "field", field, implicit: true }, field.type);
    }
    const global = symbols.lookupGlobal(e.name);
    if (global) return found({ kind: "var", sym: global }, global.type);
    const constant = constants.get(e.name);
    if (constant) return found({ kind: "const", ...constant }, constant.type);
    const system = variables.get(e.name);
    if (system) return found({ kind: "system", fn: system }, system.result);
    return error(e.pos, `'${e.name}' is not declared`);
  }

  function field(e: Extract<Expr, { kind: "field" }>): Type {
    const object = expr(e.object);
    if (object === "error") return object;
    if (isArray(object) && e.name === "length") {
      result.refs.set(e, { kind: "length" });
      return "int";
    }
    // A graphics buffer also has everything an image has.
    const property = properties.get(`${object}.${e.name}`) ?? (object === "PGraphics" ? properties.get(`PImage.${e.name}`) : undefined);
    if (property) {
      result.refs.set(e, { kind: "property", fn: property });
      return property.result;
    }
    const info = classes.get(object)?.fields.get(e.name);
    if (!info) return error(e.pos, `${object} has no field '${e.name}'`);
    result.refs.set(e, { kind: "field", field: info, implicit: false });
    return info.type;
  }

  /** The overload that needs the fewest conversions. */
  function pick(candidates: MethodInfo[], args: Type[]): MethodInfo | undefined {
    let best: MethodInfo | undefined;
    let bestCost = Infinity;
    for (const c of candidates) {
      if (c.params.length !== args.length) continue;
      const cost = c.params.reduce((sum, p, i) => sum + costOf(p, args[i]!), 0);
      if (cost < bestCost) [best, bestCost] = [c, cost];
    }
    return best;
  }

  function mismatch(pos: Pos, what: string, args: Type[], candidates: MethodInfo[]): Type {
    const expected = candidates.map((c) => c.key.replaceAll(",", ", ")).join(", ");
    return error(pos, `no ${what}(${args.join(", ")}); expected ${expected}`);
  }

  function userCall(e: Expr, f: MethodInfo, kind: "function" | "direct" | "virtual"): Type {
    const { key, label, params, result: type } = f;
    result.calls.set(e, { kind, key, label, params, result: type } as Callee);
    return type;
  }

  function builtinCall(e: Expr, fn: Builtin, receiver: boolean): Type {
    result.calls.set(e, { kind: "builtin", fn, receiver });
    return fn.result;
  }

  function call(e: CallExpr): Type {
    if (e.name === "super") return error(e.pos, "super(...) must be the first statement of a constructor");
    const isConversion = PRIMITIVES.includes(e.name) && e.args.length === 1;
    const args = e.args.map((a) => expr(a));
    if (args.includes("error")) return "error";

    if (isConversion && e.name !== "color") {
      const from = args[0]!;
      const to = e.name;
      const direct = to === "boolean" ? from === "boolean" : isNumber(from) || from === "boolean" || from === to;
      if (direct) {
        result.calls.set(e, { kind: "cast", to });
        return to;
      }
    }

    const own = currentClass ? methodsNamed(currentClass.name, e.name) : [];
    if (own.length > 0) {
      const chosen = pick(own, args);
      if (!chosen) return mismatch(e.pos, e.name, args, own);
      if (!chosen.isStatic && inStatic) return error(e.pos, `a static method cannot call '${e.name}' without an object`);
      return userCall(e, chosen, chosen.isStatic ? "function" : "virtual");
    }
    if (e.name in CALLBACKS && globals.has(e.name)) {
      return error(e.pos, `'${e.name}' is called automatically; do not call it`);
    }
    const user = globals.get(e.name);
    const chosen = user && pick(user, args);
    if (chosen) return userCall(e, chosen, "function");
    const builtin = resolve(e.name, args, distance);
    if (builtin) return builtinCall(e, builtin, false);
    if (user) return mismatch(e.pos, e.name, args, user);
    if (exists(e.name)) return error(e.pos, `no ${e.name}(${args.join(", ")}); expected ${signatures(e.name)}`);
    return error(e.pos, `unknown function '${e.name}'`);
  }

  /** Is this name used as a class, as in `PVector.add(a, b)`? */
  function className(e: Expr): ClassInfo | undefined {
    if (e.kind !== "var" || symbols.lookupLocal(e.name) || symbols.lookupGlobal(e.name)) return undefined;
    return currentClass?.fields.has(e.name) ? undefined : classes.get(e.name);
  }

  function methodCall(e: MethodExpr): Type {
    const args = () => e.args.map((a) => expr(a));

    const named = className(e.object);
    if (named) {
      const list = methodsNamed(named.name, e.name).filter((m) => m.isStatic);
      const given = args();
      if (given.includes("error")) return "error";
      const chosen = pick(list, given);
      if (chosen) return userCall(e, chosen, "function");
      return list.length ? mismatch(e.pos, e.name, given, list) : error(e.pos, `${named.name} has no static method '${e.name}'`);
    }

    if (e.object.kind === "super") {
      const parent = currentClass?.superName;
      const given = args();
      if (!parent || inStatic) return error(e.pos, "'super' needs a method in a class with a superclass");
      if (given.includes("error")) return "error";
      const chosen = pick(methodsNamed(parent, e.name), given);
      return chosen ? userCall(e, chosen, "direct") : error(e.pos, `${parent} has no method ${e.name}(${given.join(", ")})`);
    }

    const object = expr(e.object);
    const given = args();
    if (object === "error" || given.includes("error")) return "error";
    if (classes.has(object)) {
      const list = methodsNamed(object, e.name);
      if (list.length === 0) return error(e.pos, `${object} has no method '${e.name}'`);
      const chosen = pick(list, given);
      if (!chosen) return mismatch(e.pos, `${object}.${e.name}`, given, list);
      return userCall(e, chosen, chosen.isStatic ? "function" : "virtual");
    }
    let base = isArray(object) ? "array" : splitGeneric(object).base;
    // Graphics buffers have their own methods and everything an image has.
    if (base === "PGraphics" && !exists(`PGraphics.${e.name}`)) base = "PImage";
    const full = `${base}.${e.name}`;
    const builtin = resolve(full, [object, ...given], distance);
    if (builtin) return builtinCall(e, builtin, true);
    if (exists(full)) return error(e.pos, `no ${full}(${given.join(", ")}); expected ${signatures(full)}`);
    return error(e.pos, `${object} has no method '${e.name}'`);
  }

  function newObject(e: NewObjectExpr, expected?: Type): Type {
    let type = resolveType(e.type, e.pos);
    const args = e.args.map((a) => expr(a));
    if (type === "error" || args.includes("error")) return "error";
    const base = splitGeneric(type).base;
    if (base === "ArrayList" || base === "HashMap") {
      if (args.length > 0) return error(e.pos, `new ${base}() takes no arguments`);
      // `ArrayList<Ball> balls = new ArrayList();` takes its type from the left side.
      if (type === base && expected && splitGeneric(expected).base === base) type = expected;
      return type;
    }
    const info = classes.get(type);
    if (!info) return error(e.pos, `cannot use 'new' with ${type}`);
    if (info.constructors.length === 0) {
      return args.length === 0 ? type : error(e.pos, `${type} has no constructor that takes arguments`);
    }
    const chosen = pick(info.constructors, args);
    if (!chosen) return mismatch(e.pos, `new ${type}`, args, info.constructors);
    result.calls.set(e, { kind: "direct", label: chosen.label, params: chosen.params, result: "void" });
    return type;
  }

  function arrayLiteral(e: ArrayLitExpr, expected?: Type): Type {
    const type = e.type ? resolveType(e.type, e.pos) : expected;
    if (!type || type === "error" || !isArray(type)) {
      e.elements.forEach((x) => expr(x));
      return type === "error" ? type : error(e.pos, "a { } list can only be used for an array");
    }
    for (const element of e.elements) checkAssign(elementOf(type), element, element.pos, "element");
    return type;
  }
}
