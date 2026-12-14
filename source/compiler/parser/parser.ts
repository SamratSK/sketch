// Phase 2: recursive-descent parser. One function per rule in docs/grammar.md.
import type {
  BlockStmt, ClassDecl, Expr, Func, Param, Program, Stmt, SwitchCase, VarDeclStmt,
} from "./ast.ts";
import type { Diagnostics, Pos } from "../shared/diagnostics.ts";
import { TYPE_KEYWORDS, type Token, type TokenType } from "../lexer/token.ts";
import type { Type } from "../shared/types.ts";

const MAX_ERRORS = 20;
const MAX_DEPTH = 400; // protects the recursion of this and every later phase
const MODIFIERS = ["public", "private", "protected"];
const ASSIGN: TokenType[] = ["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>=", ">>>="];

// Binary operators from loosest to tightest binding.
const LEVELS: TokenType[][] = [
  ["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!="], ["<", "<=", ">", ">="],
  ["<<", ">>", ">>>"], ["+", "-"], ["*", "/", "%"],
];

const isTypeKeyword = (t: TokenType) => (TYPE_KEYWORDS as readonly string[]).includes(t);

class SyntaxFail extends Error {}

export function parse(input: Token[], diags: Diagnostics): Program {
  const tokens = input.slice(); // `>>` may be split in two while reading types
  let i = 0;
  let depth = 0;
  let errors = 0;
  const program: Program = { statements: [], functions: [], classes: [] };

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
  const name = (what: string) => expect("ident", what);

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

  // ---------- lookahead ----------

  /** The index just past a type that starts at `j`, or -1 if there is none. */
  function skipType(j: number): number {
    const type = (k: number) => tokens[k]?.type ?? "eof";
    if (!isTypeKeyword(type(j)) && type(j) !== "ident" && type(j) !== "void") return -1;
    j++;
    if (type(j) === "<") {
      let open = 0;
      do {
        const t = type(j);
        if (t === "<") open++;
        else if (t === ">") open--;
        else if (t === ">>") open -= 2;
        else if (t === ">>>") open -= 3;
        else if (t !== "ident" && !isTypeKeyword(t) && t !== "," && t !== "[" && t !== "]") return -1;
        j++;
      } while (open > 0);
    }
    while (type(j) === "[" && type(j + 1) === "]") j += 2;
    return j;
  }

  /** Does a declaration "Type name" start here? */
  function isDeclaration(): boolean {
    const end = skipType(i);
    return end >= 0 && tokens[end]?.type === "ident";
  }

  function isFunction(): boolean {
    const end = skipType(i);
    return end >= 0 && tokens[end]?.type === "ident" && tokens[end + 1]?.type === "(";
  }

  function skipModifiers(): { isStatic: boolean; final: boolean } {
    const result = { isStatic: false, final: false };
    while (true) {
      if (match("static")) result.isStatic = true;
      else if (match("final")) result.final = true;
      else if (at("ident") && MODIFIERS.includes(peek().text)) next();
      else return result;
    }
  }

  // ---------- types ----------

  function typeName(): Type {
    return nested(() => {
      const t = peek();
      if (!isTypeKeyword(t.type) && t.type !== "ident" && t.type !== "void") fail(`expected a type but found ${found()}`);
      next();
      let type: Type = t.text;
      if (t.type === "ident" && match("<")) {
        const args: Type[] = [];
        if (!at(">")) {
          do args.push(typeName());
          while (match(","));
        }
        closeAngle();
        if (args.length > 0) type += `<${args.join(",")}>`;
      }
      while (at("[") && peek(1).type === "]") {
        next();
        next();
        type += "[]";
      }
      return type;
    });
  }

  /** Reads one '>', taking it out of '>>' or '>>>' if needed. */
  function closeAngle(): void {
    const t = peek();
    if (t.type === ">>" || t.type === ">>>") {
      const rest = t.type.slice(1) as TokenType;
      tokens[i] = { type: rest, text: rest, pos: { line: t.pos.line, col: t.pos.col + 1 } };
    } else expect(">");
  }

  // ---------- declarations ----------

  while (!at("eof") && errors < MAX_ERRORS) {
    recover(() => {
      const modifiers = skipModifiers();
      if (at("class")) program.classes.push(classDecl());
      else if (isFunction()) program.functions.push(funcDecl());
      else statementInto(program.statements, modifiers.final);
    });
  }
  return program;

  function classDecl(): ClassDecl {
    const pos = next().pos;
    const className = name("a class name").text;
    const superName = match("extends") ? name("a class name").text : undefined;
    const decl: ClassDecl = { name: className, superName, fields: [], constructors: [], methods: [], pos };
    expect("{");
    while (!at("}") && !at("eof") && errors < MAX_ERRORS) {
      recover(() => {
        const { isStatic, final } = skipModifiers();
        if (at("ident") && peek().text === className && peek(1).type === "(") {
          const t = next();
          decl.constructors.push({ name: className, returnType: "void", params: params(), body: block(), pos: t.pos });
        } else if (isFunction()) {
          decl.methods.push({ ...funcDecl(), isStatic });
        } else {
          if (!isDeclaration()) fail(`expected a field or method but found ${found()}`);
          if (isStatic) fail("static fields are not supported; use a global variable");
          varDecl(decl.fields, final);
          expect(";");
        }
      });
    }
    expect("}");
    return decl;
  }

  function funcDecl(): Func {
    const returnType = typeName();
    const t = name("a function name");
    return { name: t.text, returnType, params: params(), body: block(), pos: t.pos };
  }

  function params(): Param[] {
    expect("(");
    const list: Param[] = [];
    if (!at(")")) {
      do {
        match("final");
        const type = typeName();
        const t = name("a parameter name");
        list.push({ type, name: t.text, pos: t.pos });
      } while (match(","));
    }
    expect(")");
    return list;
  }

  /** `Type a, b = 1` without the semicolon. */
  function varDecl(list: Stmt[], final: boolean): void {
    const type = typeName();
    do {
      const t = name("a variable name");
      const init = match("=") ? initializer() : undefined;
      const decl: VarDeclStmt = { kind: "varDecl", type, name: t.text, init, pos: t.pos };
      if (final) decl.final = true;
      list.push(decl);
    } while (match(","));
  }

  function initializer(): Expr {
    return at("{") ? arrayLiteral() : expr();
  }

  function arrayLiteral(type?: Type): Expr {
    return nested((): Expr => {
      const pos = expect("{").pos;
      const elements: Expr[] = [];
      while (!at("}")) {
        elements.push(initializer());
        if (!match(",")) break;
      }
      expect("}");
      return { kind: "arrayLit", type, elements, pos };
    });
  }

  // ---------- statements ----------

  function block(): BlockStmt {
    const pos = expect("{").pos;
    const body: Stmt[] = [];
    while (!at("}") && !at("eof") && errors < MAX_ERRORS) recover(() => statementInto(body));
    expect("}");
    return { kind: "block", body, pos };
  }

  /** A statement where a list is allowed, so declarations may appear. */
  function statementInto(list: Stmt[], final = false): void {
    final = match("final") || final;
    if (final || isDeclaration()) {
      varDecl(list, final);
      expect(";");
    } else if (!match(";")) {
      list.push(statement());
    }
  }

  function statement(): Stmt {
    return nested((): Stmt => {
      const pos = peek().pos;
      switch (peek().type) {
        case "{": return block();
        case "if": return ifStmt();
        case "while": return whileStmt();
        case "for": return forStmt();
        case "switch": return switchStmt();
        case "return": {
          next();
          const value = at(";") ? undefined : expr();
          expect(";");
          return { kind: "return", value, pos };
        }
        case "break":
        case "continue": {
          const kind = next().type as "break" | "continue";
          expect(";");
          return { kind, pos };
        }
        case ";":
          next();
          return { kind: "block", body: [], pos };
      }
      if (at("final") || isDeclaration()) fail("a declaration here needs braces '{ }' around it");
      const s = simple();
      expect(";");
      return s;
    });
  }

  /** An assignment, a call, or `i++`. */
  function simple(): Stmt {
    const pos = peek().pos;
    const target = expr();
    if (ASSIGN.includes(peek().type)) {
      const op = next().type;
      return { kind: "assign", target, op, value: expr(), pos };
    }
    if (!["call", "method", "incdec", "newObject"].includes(target.kind)) {
      fail(`expected a statement but found an unused value`, pos);
    }
    return { kind: "exprStmt", expr: target, pos };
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
    const init: Stmt[] = [];
    if (at("final") || isDeclaration()) {
      const final = match("final");
      const end = skipType(i);
      if (tokens[end + 1]?.type === ":") return forEach(pos);
      varDecl(init, final);
    } else if (!at(";")) {
      do init.push(simple());
      while (match(","));
    }
    expect(";");
    const cond = at(";") ? undefined : expr();
    expect(";");
    const update: Stmt[] = [];
    if (!at(")")) {
      do update.push(simple());
      while (match(","));
    }
    expect(")");
    return { kind: "for", init, cond, update, body: statement(), pos };
  }

  function forEach(pos: Pos): Stmt {
    const type = typeName();
    const t = name("a variable name");
    expect(":");
    const list = expr();
    expect(")");
    const item: VarDeclStmt = { kind: "varDecl", type, name: t.text, pos: t.pos };
    return { kind: "foreach", item, list, body: statement(), pos };
  }

  function switchStmt(): Stmt {
    const pos = next().pos;
    const value = condition();
    expect("{");
    const cases: SwitchCase[] = [];
    while (at("case") || at("default")) {
      const group: SwitchCase = { values: [], body: [], pos: peek().pos };
      // Several labels in a row share one body.
      while (at("case") || at("default")) {
        group.values.push(next().type === "case" ? expr() : "default");
        expect(":");
      }
      while (!at("case") && !at("default") && !at("}") && !at("eof") && errors < MAX_ERRORS) {
        recover(() => statementInto(group.body));
      }
      cases.push(group);
    }
    expect("}");
    return { kind: "switch", value, cases, pos };
  }

  // ---------- expressions ----------

  function expr(): Expr {
    const cond = binary(0);
    if (!at("?")) return cond;
    return nested((): Expr => {
      const pos = next().pos;
      const then = expr();
      expect(":");
      return { kind: "ternary", cond, then, orElse: expr(), pos };
    });
  }

  /** A very long chain makes a very deep tree, so it counts as nesting. */
  function guardChain(length: number): void {
    if (length + depth > MAX_DEPTH) fail("expression is nested too deeply");
  }

  function binary(level: number): Expr {
    const ops = LEVELS[level];
    if (!ops) return unary();
    let left = binary(level + 1);
    let chain = 0;
    while (ops.includes(peek().type)) {
      guardChain(++chain);
      const op = next();
      left = { kind: "binary", op: op.type, left, right: binary(level + 1), pos: op.pos };
    }
    return left;
  }

  function unary(): Expr {
    return nested((): Expr => {
      const t = peek();
      if (t.type === "-" || t.type === "!" || t.type === "~") {
        next();
        return { kind: "unary", op: t.type, operand: unary(), pos: t.pos };
      }
      if (t.type === "+") {
        next();
        return unary();
      }
      if (t.type === "++" || t.type === "--") {
        next();
        return { kind: "incdec", op: t.type, prefix: true, target: unary(), pos: t.pos };
      }
      // A cast such as (int) x is the same as int(x).
      if (t.type === "(" && isTypeKeyword(peek(1).type) && peek(2).type === ")") {
        next();
        const type = next().text;
        next();
        return { kind: "call", name: type, args: [unary()], pos: t.pos };
      }
      return postfix();
    });
  }

  function postfix(): Expr {
    let value = primary();
    let chain = 0;
    while (true) {
      const t = peek();
      if (t.type === "[") {
        next();
        const index = expr();
        expect("]");
        value = { kind: "index", object: value, index, pos: t.pos };
      } else if (t.type === ".") {
        next();
        const member = name("a field or method name");
        value = at("(")
          ? { kind: "method", object: value, name: member.text, args: args(), pos: member.pos }
          : { kind: "field", object: value, name: member.text, pos: member.pos };
      } else if (t.type === "++" || t.type === "--") {
        next();
        value = { kind: "incdec", op: t.type, prefix: false, target: value, pos: t.pos };
      } else return value;
      guardChain(++chain);
    }
  }

  function args(): Expr[] {
    expect("(");
    const list: Expr[] = [];
    if (!at(")")) {
      do list.push(expr());
      while (match(","));
    }
    expect(")");
    return list;
  }

  function primary(): Expr {
    const t = peek();
    if ((t.type === "ident" || isTypeKeyword(t.type) || t.type === "super") && peek(1).type === "(") {
      next();
      return { kind: "call", name: t.text, args: args(), pos: t.pos };
    }
    switch (t.type) {
      case "intLit":
        next();
        return { kind: "int", value: Number(t.text), pos: t.pos };
      case "floatLit":
        next();
        return { kind: "float", value: Number(t.text), pos: t.pos }; // rounded once its type is known
      case "colorLit":
        next();
        return { kind: "color", value: (0xff000000 | parseInt(t.text.slice(1), 16)) | 0, pos: t.pos };
      case "charLit":
        next();
        return { kind: "char", value: t.text.charCodeAt(0), pos: t.pos };
      case "stringLit":
        next();
        return { kind: "string", value: t.text, pos: t.pos };
      case "true":
      case "false":
        next();
        return { kind: "bool", value: t.type === "true", pos: t.pos };
      case "null":
      case "this":
      case "super":
        next();
        return { kind: t.type, pos: t.pos };
      case "ident":
        next();
        return { kind: "var", name: t.text, pos: t.pos };
      case "new":
        return creation();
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

  /** `new Ball(1)`, `new int[5]`, `new float[2][3]` or `new int[] {1, 2}`. */
  function creation(): Expr {
    const pos = next().pos;
    const t = peek();
    if (!isTypeKeyword(t.type) && t.type !== "ident") fail(`expected a type after 'new' but found ${found()}`);
    next();
    let type: Type = t.text;
    if (t.type === "ident" && match("<")) {
      const typeArgs: Type[] = [];
      if (!at(">")) {
        do typeArgs.push(typeName());
        while (match(","));
      }
      closeAngle();
      if (typeArgs.length > 0) type += `<${typeArgs.join(",")}>`;
    }
    if (!at("[")) return { kind: "newObject", type, args: args(), pos };
    const sizes: Expr[] = [];
    let openEnded = false;
    while (match("[")) {
      if (at("]")) openEnded = true;
      else if (openEnded) fail("array sizes must come before empty brackets");
      else sizes.push(expr());
      expect("]");
      type += "[]";
      guardChain(type.length / 2);
    }
    if (sizes.length > 0) return { kind: "newArray", type, sizes, pos };
    if (!at("{")) fail("give the array a size, or list its elements in { }");
    return arrayLiteral(type);
  }
}
