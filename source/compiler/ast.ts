// The abstract syntax tree. Every node has a `kind` and a source position.
import type { Pos } from "./diagnostics.ts";
import type { TokenType } from "./token.ts";

export type Type = "int" | "float" | "boolean" | "color" | "void" | "error";

export type CallExpr = { kind: "call"; name: string; args: Expr[]; pos: Pos };
export type VarExpr = { kind: "var"; name: string; pos: Pos };

export type Expr =
  | { kind: "int"; value: number; pos: Pos }
  | { kind: "float"; value: number; pos: Pos }
  | { kind: "bool"; value: boolean; pos: Pos }
  | { kind: "color"; value: number; pos: Pos } // signed ARGB
  | VarExpr
  | { kind: "unary"; op: TokenType; operand: Expr; pos: Pos }
  | { kind: "binary"; op: TokenType; left: Expr; right: Expr; pos: Pos }
  | CallExpr;

export type VarDeclStmt = { kind: "varDecl"; type: Type; name: string; init?: Expr; pos: Pos };
export type AssignStmt = { kind: "assign"; name: string; value: Expr; pos: Pos };
export type BlockStmt = { kind: "block"; body: Stmt[]; pos: Pos };

export type Stmt =
  | VarDeclStmt
  | AssignStmt
  | { kind: "exprStmt"; call: CallExpr; pos: Pos }
  | BlockStmt
  | { kind: "if"; cond: Expr; then: Stmt; orElse?: Stmt; pos: Pos }
  | { kind: "while"; cond: Expr; body: Stmt; pos: Pos }
  | { kind: "for"; init?: Stmt; cond?: Expr; update?: Stmt; body: Stmt; pos: Pos };

export type Func = { name: string; body: BlockStmt; pos: Pos };
export type Program = { statements: Stmt[]; functions: Func[] };
