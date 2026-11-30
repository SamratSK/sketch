// Phase 3: declaration, scope and type checking. Builds the symbol table.
import type { CallExpr, Expr, Program, Stmt, Type } from "./ast.ts";
import { type Builtin, exists, resolve, signatures } from "./builtins.ts";
import type { Diagnostics, Pos } from "./diagnostics.ts";
import { type Sym, Symbols } from "./symbols.ts";

export type Checked = {
  program: Program;
  symbols: Symbols;
  types: Map<Expr, Type>; // type of every expression
  refs: Map<Expr | Stmt, Sym>; // variable used by each var, assign and varDecl node
  calls: Map<CallExpr, Builtin>; // chosen overload of each call
};

const CALLBACKS = ["setup", "draw"];
const isNumber = (t: Type) => t === "int" || t === "float";
export const assignable = (to: Type, from: Type) =>
  to === from || (to === "float" && from === "int") || to === "error" || from === "error";

export function check(program: Program, diags: Diagnostics): Checked {
  const symbols = new Symbols();
  const result: Checked = { program, symbols, types: new Map(), refs: new Map(), calls: new Map() };
  const error = (pos: Pos, message: string) => diags.add("semantic", pos, message);

  const seen = new Set<string>();
  for (const f of program.functions) {
    if (!CALLBACKS.includes(f.name)) error(f.pos, `only setup() and draw() may be declared, not '${f.name}'`);
    else if (seen.has(f.name)) error(f.pos, `'${f.name}' is declared twice`);
    seen.add(f.name);
  }

  if (program.functions.length > 0) {
    const loose = program.statements.find((s) => s.kind !== "varDecl");
    if (loose) {
      error(loose.pos, "cannot mix statements outside functions with setup()/draw(); move this into a function");
    }
  }

  // Top level first, so every global exists before any function body is checked.
  program.statements.forEach(stmt);
  for (const f of program.functions) {
    symbols.enter(f.name);
    f.body.body.forEach(stmt);
    symbols.exit();
  }
  return result;

  function scoped(name: string, body: () => void): void {
    symbols.enter(name);
    body();
    symbols.exit();
  }

  function variable(name: string, node: Expr | Stmt, pos: Pos): Type {
    const symbol = symbols.lookup(name);
    if (!symbol) {
      error(pos, `'${name}' is not declared`);
      return "error";
    }
    result.refs.set(node, symbol);
    return symbol.type;
  }

  function condition(e: Expr): void {
    const t = expr(e);
    if (t !== "boolean" && t !== "error") error(e.pos, `a condition must be boolean, not ${t}`);
  }

  function stmt(s: Stmt): void {
    switch (s.kind) {
      case "varDecl": {
        // The initialiser is checked first, so `int a = a;` is an error.
        const from = s.init ? expr(s.init) : undefined;
        if (from && !assignable(s.type, from)) error(s.pos, `cannot assign ${from} to ${s.type} '${s.name}'`);
        const symbol = symbols.declare(s.name, s.type, s.pos);
        if (symbol) result.refs.set(s, symbol);
        else error(s.pos, `'${s.name}' is already declared in this scope`);
        return;
      }
      case "assign": {
        const from = expr(s.value);
        const to = variable(s.name, s, s.pos);
        if (!assignable(to, from)) error(s.pos, `cannot assign ${from} to ${to} '${s.name}'`);
        return;
      }
      case "exprStmt":
        call(s.call);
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
        return scoped("while", () => stmt(s.body));
      case "for":
        return scoped("for", () => {
          if (s.init) stmt(s.init);
          if (s.cond) condition(s.cond);
          if (s.update) stmt(s.update);
          scoped("for body", () => stmt(s.body));
        });
    }
  }

  function expr(e: Expr): Type {
    const type = typeOf(e);
    result.types.set(e, type);
    return type;
  }

  function typeOf(e: Expr): Type {
    switch (e.kind) {
      case "int": return "int";
      case "float": return "float";
      case "bool": return "boolean";
      case "color": return "color";
      case "var": return variable(e.name, e, e.pos);
      case "call": {
        const type = call(e);
        if (type !== "void") return type;
        error(e.pos, `'${e.name}' does not return a value`);
        return "error";
      }
      case "unary": {
        const t = expr(e.operand);
        if (t === "error") return "error";
        if (e.op === "!" && t === "boolean") return "boolean";
        if (e.op === "-" && isNumber(t)) return t;
        error(e.pos, `operator '${e.op}' cannot be used on ${t}`);
        return "error";
      }
      case "binary": {
        const a = expr(e.left);
        const b = expr(e.right);
        if (a === "error" || b === "error") return "error";
        const numbers = isNumber(a) && isNumber(b);
        switch (e.op) {
          case "&&":
          case "||":
            if (a === "boolean" && b === "boolean") return "boolean";
            break;
          case "==":
          case "!=":
            if (a === b || numbers) return "boolean";
            break;
          case "<":
          case "<=":
          case ">":
          case ">=":
            if (numbers) return "boolean";
            break;
          default:
            if (numbers) return a === "float" || b === "float" ? "float" : "int";
        }
        error(e.pos, `operator '${e.op}' cannot be used on ${a} and ${b}`);
        return "error";
      }
    }
  }

  function call(c: CallExpr): Type {
    const args = c.args.map(expr);
    if (!exists(c.name)) {
      error(c.pos, CALLBACKS.includes(c.name) ? `'${c.name}' is called automatically; do not call it` : `unknown function '${c.name}'`);
      return "error";
    }
    if (args.includes("error")) return "error";
    const builtin = resolve(c.name, args);
    if (!builtin) {
      error(c.pos, `no ${c.name}(${args.join(", ")}); expected ${signatures(c.name)}`);
      return "error";
    }
    result.calls.set(c, builtin);
    result.types.set(c, builtin.result);
    return builtin.result;
  }
}
