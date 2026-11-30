// Phase 2: recursive-descent parser. One function per rule in docs/grammar.md.
import type { AssignStmt, BlockStmt, CallExpr, Expr, Func, Program, Stmt, Type } from "./ast.ts";
import type { Diagnostics, Pos } from "./diagnostics.ts";
import type { Token, TokenType } from "./token.ts";

const MAX_ERRORS = 20;
const MAX_DEPTH = 400; // protects the recursion of this and every later phase
const TYPES: TokenType[] = ["int", "float", "boolean", "color"];

// Binary operators from loosest to tightest binding.
const LEVELS: TokenType[][] = [
  ["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"],
];

class SyntaxFail extends Error {}

export function parse(tokens: Token[], diags: Diagnostics): Program {
  let i = 0;
  let depth = 0;
  let errors = 0;
  const program: Program = { statements: [], functions: [] };

  const peek = (offset = 0) => tokens[Math.min(i + offset, tokens.length - 1)]!;
  const at = (type: TokenType) => peek().type === type;
  const next = () => {
    const t = peek();
    if (i < tokens.length - 1) i++;
    return t;
  };
  const match = (type: TokenType) => {
    if (!at(type)) return false;
    next();
    return true;
  };
  const found = () => (at("eof") ? "end of file" : `'${peek().text}'`);

  function fail(message: string, pos: Pos = peek().pos): never {
    diags.add("syntax", pos, message);
    errors++;
    throw new SyntaxFail();
  }
  const expect = (type: TokenType, what = `'${type}'`) =>
    at(type) ? next() : fail(`expected ${what} but found ${found()}`);

  /** Guards recursion so that very deep input gives an error, not a crash. */
  function nested<T>(rule: () => T): T {
    if (++depth > MAX_DEPTH) fail("code is nested too deeply");
    try {
      return rule();
    } finally {
      depth--;
    }
  }

  /** After an error, skip to just past the next ';' or to a '}'. */
  function synchronise(): void {
    while (!at("eof") && !at("}")) {
      if (next().type === ";") return;
    }
  }

  /** Parses one item into a list, recovering from errors. Always makes progress. */
  function recover(rule: () => void): void {
    const start = i;
    try {
      rule();
    } catch (error) {
      if (!(error instanceof SyntaxFail)) throw error;
      synchronise();
      if (i === start) next();
    }
  }

  while (!at("eof") && errors < MAX_ERRORS) {
    recover(() => {
      if (at("void")) program.functions.push(funcDecl());
      else statementInto(program.statements);
    });
  }
  return program;

  function funcDecl(): Func {
    const pos = expect("void").pos;
    const name = expect("ident", "a function name").text;
    expect("(");
    expect(")");
    return { name, body: block(), pos };
  }

  function block(): BlockStmt {
    const pos = expect("{").pos;
    const body: Stmt[] = [];
    while (!at("}") && !at("eof") && errors < MAX_ERRORS) recover(() => statementInto(body));
    expect("}");
    return { kind: "block", body, pos };
  }

  /** A statement where a list is allowed, so declarations may appear. */
  function statementInto(list: Stmt[]): void {
    if (TYPES.includes(peek().type) && peek(1).type !== "(") {
      varDecl(list);
    } else if (!match(";")) {
      list.push(statement());
    }
  }

  function varDecl(list: Stmt[]): void {
    const type = next().type as Type;
    do {
      const name = expect("ident", "a variable name");
      const init = match("=") ? expr() : undefined;
      list.push({ kind: "varDecl", type, name: name.text, init, pos: name.pos });
    } while (match(","));
    expect(";");
  }

  function statement(): Stmt {
    return nested((): Stmt => {
      const pos = peek().pos;
      if (at("{")) return block();
      if (at("if")) return ifStmt();
      if (at("while")) return whileStmt();
      if (at("for")) return forStmt();
      if (match(";")) return { kind: "block", body: [], pos };
      if (TYPES.includes(peek().type) && peek(1).type !== "(") fail("a declaration here needs braces '{ }' around it");
      const s = simple();
      expect(";");
      return s;
    });
  }

  function simple(): Stmt {
    const pos = peek().pos;
    if (at("ident") && peek(1).type === "=") return assign();
    if ((at("ident") || TYPES.includes(peek().type)) && peek(1).type === "(") {
      return { kind: "exprStmt", call: call(), pos };
    }
    fail(`expected a statement but found ${found()}`);
  }

  function assign(): AssignStmt {
    const name = expect("ident", "a variable name");
    expect("=");
    return { kind: "assign", name: name.text, value: expr(), pos: name.pos };
  }

  function condition(): Expr {
    expect("(");
    const cond = expr();
    expect(")");
    return cond;
  }

  function ifStmt(): Stmt {
    const pos = next().pos;
    const cond = condition();
    const then = statement();
    const orElse = match("else") ? statement() : undefined;
    return { kind: "if", cond, then, orElse, pos };
  }

  function whileStmt(): Stmt {
    const pos = next().pos;
    const cond = condition();
    return { kind: "while", cond, body: statement(), pos };
  }

  function forStmt(): Stmt {
    const pos = next().pos;
    expect("(");
    let init: Stmt | undefined;
    if (TYPES.includes(peek().type)) {
      const type = next().type as Type;
      const name = expect("ident", "a variable name");
      expect("=");
      init = { kind: "varDecl", type, name: name.text, init: expr(), pos: name.pos };
    } else if (!at(";")) {
      init = assign();
    }
    expect(";");
    const cond = at(";") ? undefined : expr();
    expect(";");
    const update = at(")") ? undefined : assign();
    expect(")");
    return { kind: "for", init, cond, update, body: statement(), pos };
  }

  function expr(): Expr {
    return binary(0);
  }

  function binary(level: number): Expr {
    const ops = LEVELS[level];
    if (!ops) return unary();
    let left = binary(level + 1);
    let chain = 0;
    while (ops.includes(peek().type)) {
      // A very long chain makes a very deep tree, so it counts as nesting.
      if (++chain + depth > MAX_DEPTH) fail("expression is nested too deeply");
      const op = next();
      left = { kind: "binary", op: op.type, left, right: binary(level + 1), pos: op.pos };
    }
    return left;
  }

  function unary(): Expr {
    return nested((): Expr => {
      if (at("-") || at("!")) {
        const op = next();
        return { kind: "unary", op: op.type, operand: unary(), pos: op.pos };
      }
      return primary();
    });
  }

  function primary(): Expr {
    const t = peek();
    if ((t.type === "ident" || TYPES.includes(t.type)) && peek(1).type === "(") return call();
    switch (t.type) {
      case "intLit":
        next();
        return { kind: "int", value: Number(t.text), pos: t.pos };
      case "floatLit":
        next();
        return { kind: "float", value: Math.fround(Number(t.text)), pos: t.pos };
      case "colorLit":
        next();
        return { kind: "color", value: (0xff000000 | parseInt(t.text.slice(1), 16)) | 0, pos: t.pos };
      case "true":
      case "false":
        next();
        return { kind: "bool", value: t.type === "true", pos: t.pos };
      case "ident":
        next();
        return { kind: "var", name: t.text, pos: t.pos };
      case "(": {
        next();
        const inner = expr();
        expect(")");
        return inner;
      }
      default:
        fail(`expected an expression but found ${found()}`);
    }
  }

  function call(): CallExpr {
    const name = next();
    expect("(");
    const args: Expr[] = [];
    if (!at(")")) {
      do args.push(expr());
      while (match(","));
    }
    expect(")");
    return { kind: "call", name: name.text, args, pos: name.pos };
  }
}
