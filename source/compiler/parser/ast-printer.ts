// Lays the tree out one node per line, for the text dump and the web page.
import type { Expr, Func, Program, Stmt } from "./ast.ts";
import type { Pos } from "../shared/diagnostics.ts";

export type AstLine = { depth: number; text: string; pos?: Pos };

export function printAst(program: Program): string {
  return astLines(program).map((l) => "  ".repeat(l.depth) + l.text).join("\n") + "\n";
}

export function astLines(program: Program): AstLine[] {
  const out: AstLine[] = [{ depth: 0, text: "Program" }];
  let at: Pos | undefined; // where the node being laid out starts
  const line = (depth: number, text: string) => void out.push({ depth, text, pos: at });
  /** Runs `write` with the lines it adds placed at `pos`. */
  function within(pos: Pos, write: () => void): void {
    const outer = at;
    at = pos;
    write();
    at = outer;
  }
  const exprs = (list: Expr[], d: number) => list.forEach((e) => expr(e, d));

  function expr(e: Expr, d: number): void {
    within(e.pos, () => exprNode(e, d));
  }

  function exprNode(e: Expr, d: number): void {
    switch (e.kind) {
      case "int": return void line(d, `IntLit ${e.value}`);
      case "float": return void line(d, `FloatLit ${e.value}`);
      case "bool": return void line(d, `BoolLit ${e.value}`);
      case "color": return void line(d, `ColorLit #${(e.value >>> 0).toString(16).toUpperCase().padStart(8, "0")}`);
      case "char": return void line(d, `CharLit ${JSON.stringify(String.fromCharCode(e.value))}`);
      case "string": return void line(d, `StringLit ${JSON.stringify(e.value)}`);
      case "null": return void line(d, "Null");
      case "this": return void line(d, "This");
      case "super": return void line(d, "Super");
      case "var": return void line(d, `Var ${e.name}`);
      case "unary":
        line(d, `Unary ${e.op}`);
        return expr(e.operand, d + 1);
      case "binary":
        line(d, `Binary ${e.op}`);
        return exprs([e.left, e.right], d + 1);
      case "ternary":
        line(d, "Conditional");
        return exprs([e.cond, e.then, e.orElse], d + 1);
      case "incdec":
        line(d, `${e.prefix ? "Prefix" : "Postfix"} ${e.op}`);
        return expr(e.target, d + 1);
      case "call":
        line(d, `Call ${e.name}`);
        return exprs(e.args, d + 1);
      case "method":
        line(d, `MethodCall ${e.name}`);
        return exprs([e.object, ...e.args], d + 1);
      case "field":
        line(d, `Field ${e.name}`);
        return expr(e.object, d + 1);
      case "index":
        line(d, "Index");
        return exprs([e.object, e.index], d + 1);
      case "newObject":
        line(d, `New ${e.type}`);
        return exprs(e.args, d + 1);
      case "newArray":
        line(d, `NewArray ${e.type}`);
        return exprs(e.sizes, d + 1);
      case "arrayLit":
        line(d, `ArrayLiteral${e.type ? " " + e.type : ""}`);
        return exprs(e.elements, d + 1);
    }
  }

  function exprPart(label: string, e: Expr | undefined, d: number): void {
    if (!e) return;
    within(e.pos, () => line(d, label));
    expr(e, d + 1);
  }

  function part(label: string, list: (Stmt | undefined)[], d: number): void {
    const present = list.filter((s): s is Stmt => s !== undefined);
    if (present.length === 0) return;
    within(present[0]!.pos, () => line(d, label));
    present.forEach((s) => stmt(s, d + 1));
  }

  function stmt(s: Stmt, d: number): void {
    within(s.pos, () => stmtNode(s, d));
  }

  function stmtNode(s: Stmt, d: number): void {
    switch (s.kind) {
      case "varDecl":
        line(d, `VarDecl ${s.final ? "final " : ""}${s.type} ${s.name}`);
        if (s.init) expr(s.init, d + 1);
        return;
      case "assign":
        if (s.target.kind === "var") {
          line(d, `Assign ${s.target.name}${s.op === "=" ? "" : " " + s.op}`);
        } else {
          line(d, `Assign ${s.op}`);
          expr(s.target, d + 1);
        }
        return expr(s.value, d + 1);
      case "exprStmt":
        return expr(s.expr, d);
      case "block":
        line(d, "Block");
        return s.body.forEach((x) => stmt(x, d + 1));
      case "if":
        line(d, "If");
        exprPart("Condition", s.cond, d + 1);
        part("Then", [s.then], d + 1);
        return part("Else", [s.orElse], d + 1);
      case "while":
        line(d, "While");
        exprPart("Condition", s.cond, d + 1);
        return part("Body", [s.body], d + 1);
      case "for":
        line(d, "For");
        part("Init", s.init, d + 1);
        exprPart("Condition", s.cond, d + 1);
        part("Update", s.update, d + 1);
        return part("Body", [s.body], d + 1);
      case "foreach":
        line(d, "ForEach");
        stmt(s.item, d + 1);
        exprPart("In", s.list, d + 1);
        return part("Body", [s.body], d + 1);
      case "return":
        line(d, "Return");
        if (s.value) expr(s.value, d + 1);
        return;
      case "break":
        return void line(d, "Break");
      case "continue":
        return void line(d, "Continue");
      case "switch":
        line(d, "Switch");
        expr(s.value, d + 1);
        for (const group of s.cases) {
          within(group.pos, () => {
            line(d + 1, "Case");
            for (const v of group.values) v === "default" ? line(d + 2, "Default") : expr(v, d + 2);
            part("Body", group.body, d + 2);
          });
        }
    }
  }

  function func(f: Func, label: string, d: number): void {
    const params = f.params.map((p) => `${p.type} ${p.name}`).join(", ");
    within(f.pos, () => line(d, `${label} ${f.name}${params ? `(${params})` : ""}${f.returnType === "void" ? "" : ` : ${f.returnType}`}`));
    stmt(f.body, d + 1);
  }

  program.statements.forEach((s) => stmt(s, 1));
  program.functions.forEach((f) => func(f, "Function", 1));
  for (const c of program.classes) {
    if (c.library) continue;
    within(c.pos, () => line(1, `Class ${c.name}${c.superName ? ` extends ${c.superName}` : ""}`));
    c.fields.forEach((f) => stmt(f, 2));
    c.constructors.forEach((f) => func(f, "Constructor", 2));
    c.methods.forEach((f) => func(f, f.isStatic ? "StaticMethod" : "Method", 2));
  }
  return out;
}
