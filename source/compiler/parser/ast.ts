// The abstract syntax tree. Every node has a `kind` and a source position.
import type { Pos } from "../shared/diagnostics.ts";
import type { TokenType } from "../lexer/token.ts";
import type { Type } from "../shared/types.ts";

export type { Type };

export type CallExpr = { kind: "call"; name: string; args: Expr[]; pos: Pos };
export type VarExpr = { kind: "var"; name: string; pos: Pos };
export type FieldExpr = { kind: "field"; object: Expr; name: string; pos: Pos };
export type IndexExpr = { kind: "index"; object: Expr; index: Expr; pos: Pos };
export type MethodExpr = { kind: "method"; object: Expr; name: string; args: Expr[]; pos: Pos };
export type NewObjectExpr = { kind: "newObject"; type: Type; args: Expr[]; pos: Pos };
export type IncDecExpr = { kind: "incdec"; op: "++" | "--"; prefix: boolean; target: Expr; pos: Pos };
/** `{1, 2}`: its type comes from the declaration or `new` it belongs to. */
export type ArrayLitExpr = { kind: "arrayLit"; type?: Type; elements: Expr[]; pos: Pos };

export type Expr =
  | { kind: "int"; value: number; pos: Pos }
  | { kind: "float"; value: number; pos: Pos }
  | { kind: "bool"; value: boolean; pos: Pos }
  | { kind: "color"; value: number; pos: Pos } // signed ARGB
  | { kind: "char"; value: number; pos: Pos } // character code
  | { kind: "string"; value: string; pos: Pos }
  | { kind: "null"; pos: Pos }
  | { kind: "this"; pos: Pos }
  | { kind: "super"; pos: Pos }
  | VarExpr
  | { kind: "unary"; op: TokenType; operand: Expr; pos: Pos }
  | { kind: "binary"; op: TokenType; left: Expr; right: Expr; pos: Pos }
  | { kind: "ternary"; cond: Expr; then: Expr; orElse: Expr; pos: Pos }
  | IncDecExpr
  | CallExpr
  | MethodExpr
  | FieldExpr
  | IndexExpr
  | NewObjectExpr
  | { kind: "newArray"; type: Type; sizes: Expr[]; pos: Pos } // type is the whole array type
  | ArrayLitExpr;

export type VarDeclStmt = { kind: "varDecl"; type: Type; name: string; init?: Expr; final?: boolean; pos: Pos };
/** `target = value`, or a compound form such as `+=`. */
export type AssignStmt = { kind: "assign"; target: Expr; op: TokenType; value: Expr; pos: Pos };
export type BlockStmt = { kind: "block"; body: Stmt[]; pos: Pos };
export type SwitchCase = { values: (Expr | "default")[]; body: Stmt[]; pos: Pos };

export type Stmt =
  | VarDeclStmt
  | AssignStmt
  | { kind: "exprStmt"; expr: Expr; pos: Pos }
  | BlockStmt
  | { kind: "if"; cond: Expr; then: Stmt; orElse?: Stmt; pos: Pos }
  | { kind: "while"; cond: Expr; body: Stmt; pos: Pos }
  | { kind: "for"; init: Stmt[]; cond?: Expr; update: Stmt[]; body: Stmt; pos: Pos }
  | { kind: "foreach"; item: VarDeclStmt; list: Expr; body: Stmt; pos: Pos }
  | { kind: "return"; value?: Expr; pos: Pos }
  | { kind: "break"; pos: Pos }
  | { kind: "continue"; pos: Pos }
  | { kind: "switch"; value: Expr; cases: SwitchCase[]; pos: Pos };

export type Param = { type: Type; name: string; pos: Pos };
/** A function, method or constructor (a constructor has returnType "void"). */
export type Func = { name: string; returnType: Type; params: Param[]; body: BlockStmt; isStatic?: boolean; pos: Pos };

export type ClassDecl = {
  name: string;
  superName?: string;
  fields: VarDeclStmt[];
  constructors: Func[];
  methods: Func[];
  library?: boolean; // part of the built-in library, hidden from phase output
  pos: Pos;
};

export type Program = { statements: Stmt[]; functions: Func[]; classes: ClassDecl[] };
