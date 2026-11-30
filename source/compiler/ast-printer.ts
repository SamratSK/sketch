// Prints the tree as indented text, one node per line.
import type { Expr, Program, Stmt } from "./ast.ts";

export function printAst(program: Program): string {
  const out: string[] = ["Program"];
  const line = (depth: number, text: string) => out.push("  ".repeat(depth) + text);

  function expr(e: Expr, d: number): void {
    switch (e.kind) {
      case "int": return void line(d, `IntLit ${e.value}`);
      case "float": return void line(d, `FloatLit ${e.value}`);
      case "bool": return void line(d, `BoolLit ${e.value}`);
      case "color": return void line(d, `ColorLit #${(e.value >>> 0).toString(16).toUpperCase().padStart(8, "0")}`);
      case "var": return void line(d, `Var ${e.name}`);
      case "unary":
        line(d, `Unary ${e.op}`);
        return expr(e.operand, d + 1);
      case "binary":
        line(d, `Binary ${e.op}`);
        expr(e.left, d + 1);
        return expr(e.right, d + 1);
      case "call":
        line(d, `Call ${e.name}`);
        return e.args.forEach((a) => expr(a, d + 1));
    }
  }

  function exprPart(label: string, e: Expr | undefined, d: number): void {
    if (!e) return;
    line(d, label);
    expr(e, d + 1);
  }

  function stmtPart(label: string, s: Stmt | undefined, d: number): void {
    if (!s) return;
    line(d, label);
    stmt(s, d + 1);
  }

  function stmt(s: Stmt, d: number): void {
    switch (s.kind) {
      case "varDecl":
        line(d, `VarDecl ${s.type} ${s.name}`);
        if (s.init) expr(s.init, d + 1);
        return;
      case "assign":
        line(d, `Assign ${s.name}`);
        return expr(s.value, d + 1);
      case "exprStmt":
        return expr(s.call, d);
      case "block":
        line(d, "Block");
        return s.body.forEach((x) => stmt(x, d + 1));
      case "if":
        line(d, "If");
        exprPart("Condition", s.cond, d + 1);
        stmtPart("Then", s.then, d + 1);
        return stmtPart("Else", s.orElse, d + 1);
      case "while":
        line(d, "While");
        exprPart("Condition", s.cond, d + 1);
        return stmtPart("Body", s.body, d + 1);
      case "for":
        line(d, "For");
        stmtPart("Init", s.init, d + 1);
        exprPart("Condition", s.cond, d + 1);
        stmtPart("Update", s.update, d + 1);
        return stmtPart("Body", s.body, d + 1);
    }
  }

  program.statements.forEach((s) => stmt(s, 1));
  for (const f of program.functions) {
    line(1, `Function ${f.name}`);
    stmt(f.body, 2);
  }
  return out.join("\n") + "\n";
}
