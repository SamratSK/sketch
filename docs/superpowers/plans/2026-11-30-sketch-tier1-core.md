# Sketch Tier 1 (Core) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A web page where core Sketch programs are compiled through every compiler phase and run on a canvas.

**Architecture:** A browser-independent compiler in `source/compiler/`, one file per phase. Drawing goes through a `Surface` interface (canvas in the browser, recorder in tests and CLI). The page runs compiler and VM in a Web Worker.

**Tech Stack:** TypeScript, Bun 1.4 (run, test, bundle, serve), Canvas 2D. No runtime libraries.

**Spec:** `docs/superpowers/specs/2026-11-30-processing-dsl-design.md`

## Global Constraints

- Bun only: `bun test`, `bun run`, `Bun.build`, `Bun.serve`. Dev dependencies only `typescript`, `@types/bun`.
- TypeScript `strict`; `bun run check` (`tsc --noEmit`) passes after every task.
- Plain functions, string unions and discriminated unions (`kind` field). No class hierarchies, no generic frameworks: the author must explain and modify it in a viva.
- `source/compiler/` and `source/runtime/painter.ts` use no DOM or Bun APIs.
- Files end in `.sk`. Folders: `source/`, `testcases/`, `outputs/`, `screenshots/`, `README.md`.
- Errors are lexical, syntax, semantic or runtime, each with line, column, source line and caret. No target code if any compile error exists.
- Every program behaves identically with and without optimization.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push.

## Review Focus

1. Missing `}` or stray tokens at end of file: errors are reported and the parser terminates. (Task 2)
2. A variable changed inside a loop: the optimizer must not treat it as constant. (Task 6)
3. `int` arithmetic past 32 bits and `float` precision: wraps and rounds as in Processing, not as JavaScript numbers. (Task 4)
4. A file with BOM, CRLF and tabs: compiles, with correct line and caret. (Task 1)
5. An endless loop or endless printing in the browser: the page stays responsive and Stop works. (Task 8)

## Shared conventions

Tests live in `source/tests/`, use `import { test, expect } from "bun:test"`, and import with `.ts` extensions. Snippets below go inside `test(...)` blocks. Before implementing, `bun test` fails (missing module or assertion); after, all tests pass.

---

### Task 1: Scaffold, diagnostics, lexer

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `source/compiler/{diagnostics,token,lexer}.ts`, `source/tests/lexer.test.ts`
- Delete: `src/`, `out/`, `justfile`

**Interfaces — Produces:**
- `type Pos = { line: number; col: number }` (1-based)
- `type ErrorKind = "lexical" | "syntax" | "semantic" | "runtime"`; `type Diagnostic = { kind: ErrorKind; pos: Pos; message: string }`
- `class Diagnostics { items: Diagnostic[]; add(kind: ErrorKind, pos: Pos, message: string): void; get hasErrors(): boolean; render(source: string): string }`
- `type Token = { type: TokenType; text: string; pos: Pos }`
- `type TokenType`: `"int" "float" "boolean" "color" "void" "if" "else" "while" "for" "true" "false" "ident" "intLit" "floatLit" "colorLit" "+" "-" "*" "/" "%" "=" "==" "!=" "<" "<=" ">" ">=" "&&" "||" "!" "(" ")" "{" "}" ";" "," "eof"`
- `lex(source: string, diags: Diagnostics): Token[]`, ending in `eof`

Rules: comments `//` and `/* */`; floats are `1.5` or `.5` (`1.` is an error); colour literal is `#` plus exactly 6 hex digits; `12abc`, int literals above 2147483647, a single `&` or `|`, and unterminated `/*` are lexical errors. After an error skip the bad text and continue. A leading BOM is ignored; `\r\n` is one newline; a tab is one column.

- [ ] **Step 1: `git init`**; `.gitignore` holds `node_modules/`, `dist/`, `outputs/`. `package.json` scripts: `"test": "bun test"`, `"check": "tsc --noEmit"`, `"sketch": "bun source/cli.ts"`, `"build": "bun scripts/build.ts"`, `"dev": "bun scripts/build.ts && bun scripts/serve.ts"`. `tsconfig.json`: `strict`, `noEmit`, `module: "preserve"`, `allowImportingTsExtensions`, `lib: ["ESNext","DOM"]`, `types: ["bun"]`. Run `bun add -d typescript @types/bun`.
- [ ] **Step 2: Write the failing tests**

```ts
const d = new Diagnostics();
const t = lex("int a = 10; // c\n/* x */ a = a + .5;", d);
expect(t.map(x => x.type)).toEqual(["int","ident","=","intLit",";","ident","=","ident","+","floatLit",";","eof"]);
expect(t[5].pos).toEqual({ line: 2, col: 9 });

for (const bad of ["@", "1.", "12abc", "2147483648", "#12", "a & b", "/* open"]) {
  const e = new Diagnostics();
  lex(bad, e);
  expect(e.items[0]?.kind).toBe("lexical");
}

const w = new Diagnostics();
const win = "\uFEFFint a;\r\n\t@";
lex(win, w);
expect(w.items.length).toBe(1);
expect(w.render(win)).toBe("lexical error at 2:2: unknown character '@'\n    \t@\n    \t^\n");
```

- [ ] **Step 3: Run `bun test`** — expect failure.
- [ ] **Step 4: Implement.** `render` indents source and caret by 4 spaces and copies tabs into the caret line.
- [ ] **Step 5: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 6: Commit** `feat: add lexer and diagnostics`.

---

### Task 2: Parser and AST

**Files:** Create `source/compiler/{ast,parser,ast-printer}.ts`, `source/tests/parser.test.ts`, `docs/grammar.md`

**Interfaces**
- Consumes: `Token`, `Diagnostics`, `Pos`
- Produces (`ast.ts`; every node has `kind` and `pos`):
  - `type Type = "int" | "float" | "boolean" | "color" | "void" | "error"`
  - `Expr`: `int|float|bool|color {value: number | boolean}`, `var {name}`, `unary {op: TokenType; operand}`, `binary {op: TokenType; left; right}`, `call {name; args: Expr[]}`; `type CallExpr = Extract<Expr, {kind: "call"}>`
  - `Stmt`: `varDecl {type; name; init?}`, `assign {name; value}`, `exprStmt {call}`, `block {body: Stmt[]}`, `if {cond; then; orElse?}`, `while {cond; body}`, `for {init?; cond?; update?; body}`
  - `type Func = { name: string; body: BlockStmt; pos: Pos }`; `type Program = { statements: Stmt[]; functions: Func[] }`
- `parse(tokens: Token[], diags: Diagnostics): Program`; `printAst(p: Program): string`

- [ ] **Step 1: Write `docs/grammar.md`** (the CFG the brief asks for; one parser function per rule):

```
program    := (varDecl | funcDecl | statement)* EOF
funcDecl   := 'void' IDENT '(' ')' block
varDecl    := type IDENT ('=' expr)? (',' IDENT ('=' expr)?)* ';'
type       := 'int' | 'float' | 'boolean' | 'color'
block      := '{' statement* '}'
statement  := varDecl | block | ifStmt | whileStmt | forStmt | simple ';' | ';'
simple     := IDENT '=' expr | call
ifStmt     := 'if' '(' expr ')' statement ('else' statement)?
whileStmt  := 'while' '(' expr ')' statement
forStmt    := 'for' '(' forInit? ';' expr? ';' assign? ')' statement
forInit    := type IDENT '=' expr | assign
assign     := IDENT '=' expr
expr       := and ('||' and)*
and        := equality ('&&' equality)*
equality   := relational (('=='|'!=') relational)*
relational := additive (('<'|'<='|'>'|'>=') additive)*
additive   := term (('+'|'-') term)*
term       := unary (('*'|'/'|'%') unary)*
unary      := ('-'|'!') unary | primary
primary    := INT_LIT | FLOAT_LIT | COLOR_LIT | 'true' | 'false'
            | IDENT | call | '(' expr ')'
call       := (IDENT | 'int' | 'float' | 'color') '(' (expr (',' expr)*)? ')'
```

`int a, b;` becomes two `varDecl`s. A declaration as the unbraced body of `if`/`while`/`for` is a syntax error. `else` binds to the nearest `if`.

- [ ] **Step 2: Write the failing tests** (export `parseSource(src, d = new Diagnostics())` from `source/tests/helpers.ts`)

```ts
const d = new Diagnostics();
expect(printAst(parseSource("int b; b = a + 20 * 2;", d))).toBe(
`Program
  VarDecl int b
  Assign b
    Binary +
      Var a
      Binary *
        IntLit 20
        IntLit 2
`);
expect(d.hasErrors).toBe(false);

const two = new Diagnostics();
parseSource("int = 3;\nfloat y = ;\nint z;", two);
expect(two.items.length).toBe(2);

for (const bad of ["void setup() {", "}", "if (a) int x;", "x = (1 + ;", "for (;;", ") ) )"]) {
  const e = new Diagnostics();
  parseSource(bad, e);                       // must return, not hang or throw
  expect(e.items.length).toBeGreaterThan(0);
  expect(e.items.length).toBeLessThanOrEqual(20);
}
```

- [ ] **Step 3: Run `bun test`** — expect failure.
- [ ] **Step 4: Implement.** On error, record it, then synchronise past the next `;` or to a `}`; every loop iteration must consume at least one token; stop after 20 errors.
- [ ] **Step 5: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 6: Commit** `feat: add parser and AST`.

---

### Task 3: Semantic analysis, symbol table, built-in signatures

**Files:** Create `source/compiler/{symbols,builtins,env,checker}.ts`, `source/tests/checker.test.ts`

**Interfaces**
- Consumes: AST types, `Diagnostics`
- Produces:
  - `type Sym = { name: string; type: Type; scope: string; depth: number; slot: number; pos: Pos }`
  - `class Symbols { enter(scope: string): void; exit(): void; declare(name, type, pos): Sym | undefined; lookup(name): Sym | undefined; all: Sym[]; table(): string }` (`declare` returns undefined if already in the current scope)
  - `type Builtin = { name: string; params: Type[]; result: Type; graphics: boolean; impl: (env: Env, args: number[], pos: Pos) => number }`; `resolve(name: string, args: Type[]): Builtin | undefined`; `exists(name: string): boolean`
  - `interface Env {}` (fields added in Tasks 5 and 7)
  - `type Checked = { program: Program; symbols: Symbols; types: Map<Expr, Type>; refs: Map<Expr | Stmt, Sym>; calls: Map<CallExpr, Builtin> }`; `refs` keyed by `var`, `assign`, `varDecl` nodes
  - `check(program: Program, diags: Diagnostics): Checked`

Built-ins (implementations throw until Tasks 5 and 7):

| Console (`graphics: false`) | Graphics (`graphics: true`) |
|---|---|
| `print(T)`, `println(T)` for int, float, boolean, color | `size(int,int)` |
| `println()` | `background`, `fill`, `stroke`: each `(float)`, `(float,float,float)`, `(color)` |
| `readInt()`→int, `readFloat()`→float | `fill`, `stroke`: also `(float,float,float,float)` |
| `int(float)`, `int(int)`→int | `noFill()`, `noStroke()`, `strokeWeight(float)` |
| `float(int)`, `float(float)`→float | `point(f,f)`, `line(f,f,f,f)`, `rect(f,f,f,f)`, `circle(f,f,f)`, `ellipse(f,f,f,f)` |
| `color(float)`, `color(f,f,f)`, `color(f,f,f,f)`→color | |

Overloads: a parameter accepts the exact type, or `int` where `float` is declared; fewest widenings wins.

Semantic rules:
- `int`→`float` is implicit; every other mismatch is an error. `color` is not numeric.
- Arithmetic (including `%`): numeric, float if either side is float. Ordering: numeric → boolean. `==`/`!=`: same type or both numeric. `&&`, `||`, `!`: boolean. Conditions: boolean.
- Use before declaration, undeclared names and redeclaration in the same scope are errors; inner scopes may shadow. An initialiser is checked before its name is declared.
- Every declared variable gets its own slot from 0.
- If functions are present, top level may hold only declarations ("cannot mix"). Globals are checked in order first, then function bodies.
- Only `setup` and `draw` may be declared, once each; user code cannot call them.
- The `error` type suppresses follow-on errors.

- [ ] **Step 1: Write the failing tests** (`errs(src)` checks and returns the `Diagnostics`)

```ts
for (const ok of [
  "int a; int b; a = 10; b = a + 20 * 2; print(b);",
  "float x = 1; { int x = 2; } circle(x, 1, 2); color c = #FF0000; fill(c); fill(0);",
  "float x; void setup() { size(10,10); } void draw() { x = x + 1; }",
]) expect(errs(ok).items).toEqual([]);

for (const bad of [
  "x = 1;", "int a; int a;", "int a = a;", "{ int a; } a = 1;", "int a = 1.5;",
  "boolean b = 1;", "color c = 5;", "if (1) {}", "int a = true + 1;", "circle(1, 2);",
  "nope();", "void draw() {} int a; a = 1;", "void foo() {}", "void setup() {} void setup() {}"]) {
  expect(errs(bad).items.map(i => i.kind)).toEqual(["semantic"]);
}

const c = check(parseSource("int a; { float a; }"), new Diagnostics());
expect(c.symbols.all.map(s => s.slot)).toEqual([0, 1]);
```

- [ ] **Step 2: Run `bun test`** — expect failure.
- [ ] **Step 3: Implement.** `table()` prints columns `name type scope depth slot line`; `all` keeps symbols after their scope exits.
- [ ] **Step 4: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 5: Commit** `feat: add semantic analysis and symbol table`.

---

### Task 4: Operators and three-address code

**Files:** Create `source/compiler/{op,tac,tacgen}.ts`, `source/tests/tac.test.ts`

**Interfaces**
- Consumes: `Checked`
- Produces:
  - `type Op`: `"iadd" "isub" "imul" "idiv" "imod" "ineg" "fadd" "fsub" "fmul" "fdiv" "fmod" "fneg" "ilt" "ile" "igt" "ige" "ieq" "ine" "flt" "fle" "fgt" "fge" "feq" "fne" "not" "i2f" "f2i"`
  - `evalOp(op: Op, a: number, b?: number): number` — used by both optimizer and VM. int results wrap with `| 0` (`Math.imul` for multiply); float results use `Math.fround`; booleans are 1/0; `idiv`/`imod` by zero throw `DivideByZero`; float divide by zero gives Infinity; `f2i` truncates, NaN → 0, clamps to the int range.
  - `formatValue(type: Type, value: number): string` — int plain; float is the shortest text that `Math.fround`s back to the value, with `.0` added when integral; `true`/`false`; colour `#AARRGGBB`.
  - `type Operand = {kind:"const"; type: Type; value: number} | {kind:"var"; slot: number; name: string} | {kind:"temp"; id: number}`
  - `Instr`: `copy {dst; src}`, `bin {dst; op; a; b; pos}`, `un {dst; op; a}`, `label {name}`, `jump {label}`, `ifFalse {cond; label}`, `param {value}`, `call {dst?; fn: Builtin; pos}`, `ret`
  - `type TacFunction = { name: string; code: Instr[] }`; `type TacProgram = { functions: TacFunction[]; slotCount: number }`
  - `printTac(f: TacFunction): string`; `generateTac(c: Checked): TacProgram`

Rules: first function is `<init>` (top-level statements or global initialisers), then `setup`, `draw` if present; each ends with `ret`. A declaration without initialiser assigns zero/false. `&&`/`||` short-circuit with jumps. All arguments are evaluated first, then `param`s emitted consecutively, then the call. `int()`/`float()` lower to `f2i`/`i2f` (or nothing); implicit widening emits `i2f`. Temps start at 1, unique per program. Names declared more than once print as `name#slot`.

- [ ] **Step 1: Write the failing tests** (export `tac(src)` from `helpers.ts`)

```ts
expect(printTac(tac("int a; int b; a = 10; b = a + 20 * 2; print(b);").functions[0])).toBe(
`a = 0
b = 0
a = 10
t1 = 20 * 2
t2 = a + t1
b = t2
param b
call print, 1
ret
`);
expect(printTac(tac("int i = 0; while (i < 3) { i = i + 1; }").functions[0])).toBe(
`i = 0
L1:
t1 = i < 3
ifFalse t1 goto L2
t2 = i + 1
i = t2
goto L1
L2:
ret
`);
expect(evalOp("iadd", 2147483647, 1)).toBe(-2147483648);
expect(evalOp("imul", 100000, 100000)).toBe(1410065408);
expect(evalOp("idiv", -7, 2)).toBe(-3);
expect(evalOp("fadd", Math.fround(0.1), Math.fround(0.2))).toBe(Math.fround(0.3));
expect(formatValue("float", Math.fround(0.1))).toBe("0.1");
expect(formatValue("float", 2)).toBe("2.0");
expect(() => evalOp("imod", 1, 0)).toThrow(DivideByZero);
```

- [ ] **Step 2: Run `bun test`** — expect failure.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 5: Commit** `feat: generate three-address code`.

---

### Task 5: Target code, VM, console built-ins, CLI

**Files:** Create `source/compiler/{code,codegen,vm,pipeline}.ts`, `source/cli.ts`, `source/tests/vm.test.ts`; modify `builtins.ts`, `env.ts`

**Interfaces**
- Consumes: TAC types, `evalOp`, `Builtin`
- Produces:
  - `type OpCode = "PUSH" | "LOAD" | "STORE" | "POP" | "ALU" | "JMP" | "JZ" | "CALLB" | "RET"`; `type Instruction = { code: OpCode; arg?: number; op?: Op; builtin?: Builtin; pos?: Pos; comment?: string }`; `type CodeProgram = { functions: { name: string; code: Instruction[] }[]; slotCount: number }`; `printCode(p): string`
  - `generateCode(t: TacProgram): CodeProgram` (temp `n` lives in slot `slotCount + n - 1`; labels become instruction indexes)
  - `class Vm { constructor(p: CodeProgram, env: Env); has(name: string): boolean; run(name: string): void }`; globals persist between calls
  - `class RuntimeError extends Error { pos: Pos }`
  - `interface Env { out: (text: string) => void; input: string[] }` (`readInt`/`readFloat` take the next line)
  - `compile(source: string, opts: { optimize: boolean }): Compilation` where `Compilation = { tokens; ast; checked?; tac?; optimized?; code?; diagnostics }`. Syntax errors skip checking; any error leaves `code` undefined. `optimized` equals `tac` until Task 6.
  - `main(argv: string[], io: { out(s: string): void; err(s: string): void; stdin: string }): number` in `cli.ts`, run when `import.meta.main`; exit 0 ok, 1 compile error, 2 runtime error, 64 usage or unreadable file

- [ ] **Step 1: Write the failing tests** (export `run(src, optimize = false, stdin = "")` from `helpers.ts`: expects no compile errors, runs `<init>`, returns printed text)

```ts
expect(run("int a; int b; a = 10; b = a + 20 * 2; print(b);")).toBe("50");
expect(run("for (int i = 0; i < 3; i = i + 1) print(i);")).toBe("012");
expect(run("float x = readInt(); print(x / 2);", false, "5\n")).toBe("2.5");
expect(run("int z = 0; print(z != 0 && 1 / z > 0);")).toBe("false");
for (const [src, input] of [["int z = 0; print(1 / z);", ""], ["print(readInt());", "abc\n"], ["print(readInt());", ""]]) {
  expect(() => run(src, false, input)).toThrow(RuntimeError);
}
expect(compile("x = 1;", { optimize: false }).code).toBeUndefined();
```

- [ ] **Step 2: Run `bun test`** — expect failure.
- [ ] **Step 3: Implement.** The VM is one `switch` over `OpCode` with a `number[]` operand stack and `number[]` slots. `readInt` accepts only `/^[+-]?\d+$/` within the int range.
- [ ] **Step 4: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 5: Commit** `feat: add stack VM, pipeline and CLI`.

---

### Task 6: Optimizer

**Files:** Create `source/compiler/optimizer.ts`, `source/tests/optimizer.test.ts`; modify `pipeline.ts`, `cli.ts` (`-O0`)

**Interfaces**
- Consumes: TAC types, `evalOp`
- Produces: `optimize(p: TacProgram): TacProgram` (does not mutate the input); one function per technique, repeated until nothing changes.

A basic block ends at a label and after any jump or `ret`.

| Pass | Rule |
|---|---|
| Constant folding | Evaluate constant operands; never fold integer divide or modulo by zero. A constant `ifFalse` becomes `goto` or is removed. |
| Constant and copy propagation | Within a block; a mapping dies when its source or destination is reassigned. Built-ins never write variables. |
| Algebraic simplification | int: `x+0`, `0+x`, `x-0`, `x*1`, `1*x`, `x/1`, `x*0`, `0*x`. float: only `x*1`, `1*x`, `x/1`. |
| Common-subexpression elimination | Same op and operands within a block, neither reassigned since. |
| Dead-code elimination | Drop unreachable code, unused labels, and assignments to temps or variables never read anywhere in the program. Keep calls, and integer divide/modulo unless the divisor is a non-zero constant. |

- [ ] **Step 1: Write the failing tests** (`opt(src)` = `printTac(optimize(tac(src)).functions[0])`)

```ts
expect(opt("int a; int b; a = 10; b = a + 20 * 2; print(b);")).toBe("param 50\ncall print, 1\nret\n");
expect(opt("int a = readInt(); int b = readInt(); print(a * b); print(a * b);").split("\n").filter(l => l.includes("*")).length).toBe(1);
expect(opt("int a = readInt(); print(a * 1 + 0);")).not.toMatch(/[*+]/);
expect(opt("int z = 0; int q = 1 / z;")).toContain("/");
expect(opt("int a = readInt();")).toContain("readInt");
for (const p of [
  "int i = 0; int s = 0; while (i < 4) { s = s + i; i = i + 1; } print(s); print(i);",
  "int a = 1; if (readInt() > 0) { a = 2; } print(a);",
  "int a = 5; int b = a; a = 7; print(b); print(a + b);",
  "float x = 0.0; print(1.0 / x); print(x * 0);",
]) expect(run(p, true, "1\n")).toBe(run(p, false, "1\n"));
```

- [ ] **Step 2: Run `bun test`** — expect failure.
- [ ] **Step 3: Implement**, and make `compile` with `optimize: true` fill `optimized` and generate code from it.
- [ ] **Step 4: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 5: Commit** `feat: add optimizer`.

---

### Task 7: Graphics runtime

**Files:** Create `source/runtime/{surface,painter,recorder,runner}.ts`, `testcases/examples/{bounce,mandelbrot}.sk`, `source/tests/graphics.test.ts`; modify `builtins.ts`, `env.ts`, `cli.ts`

**Interfaces**
- Consumes: `Vm`, `CodeProgram`, `Env`
- Produces:
  - `interface Surface { size(w, h): void; clear(argb): void; point(x, y, argb): void; line(x1, y1, x2, y2, stroke, weight): void; rect(x, y, w, h, fill, stroke, weight): void; ellipse(cx, cy, w, h, fill, stroke, weight): void }` (all numbers; `fill`/`stroke` are `number | null`)
  - `class Painter { constructor(surface: Surface) }` — holds fill, stroke, weight; one method per graphics built-in
  - `class Recorder implements Surface { log: string[] }` — one entry per call, name then arguments, space separated, colours as `#AARRGGBB`, `none` for null
  - `Env` gains `painter: Painter`
  - `start(code: CodeProgram, env: Env): { frame: (() => void) | undefined }` — runs `<init>` and `setup`; `frame` runs `draw` once
  - CLI flags `--frames N` (default 1), `--draw` (print the recorder log)

Defaults as in Processing: 100×100, background gray 204, white fill, black stroke, weight 1. A surface starts as 100×100 gray, and `Surface.size` repaints gray itself, so `Painter` makes no extra calls for defaults. `circle` takes a diameter; `ellipse` takes centre, width, height; `rect` takes top-left. Channels clamp to 0–255. `size` outside 1–4096 is a runtime error. `point` with weight ≤ 1 calls `surface.point` on (floor x, floor y); heavier points are a filled circle of the stroke colour.

- [ ] **Step 1: Write the failing tests** (`draw(src, optimize, frames)` returns the recorder log)

```ts
expect(draw("size(20,20); background(0); stroke(#FF0000); point(10.7,10);", true, 0))
  .toEqual(["size 20 20", "clear #FF000000", "point 10 10 #FFFF0000"]);
expect(draw("noStroke(); fill(0,300,0); circle(5,5,4);", true, 0)).toEqual(["ellipse 5 5 4 4 #FF00FF00 none 1"]);
expect(draw("float x; void setup() { noStroke(); } void draw() { rect(x,0,2,2); x = x + 4; }", true, 3).at(-1))
  .toBe("rect 8 0 2 2 #FFFFFFFF none 1");
for (const bad of ["size(0,0);", "size(100000,10);"]) expect(() => draw(bad, true, 0)).toThrow(RuntimeError);
for (const f of ["bounce", "mandelbrot"]) {
  const src = await Bun.file(`testcases/examples/${f}.sk`).text();
  expect(draw(src, true, 3)).toEqual(draw(src, false, 3));
}
```

- [ ] **Step 2: Create the examples.** `bounce.sk`: a `setup`/`draw` circle moving right (400×300, `x = x + 2.0`, wraps after 400). `mandelbrot.sk`: 400×300, static mode, 50 iterations, `cx = px / 133.0 - 2.0`, `cy = py / 150.0 - 1.0`, `stroke(color(0, 0, n * 5)); point(px, py);`.
- [ ] **Step 3: Run `bun test`** — expect failure.
- [ ] **Step 4: Implement.** Raise the test timeout for the Mandelbrot comparison if needed.
- [ ] **Step 5: Run `bun test` and `bun run check`** — expect pass.
- [ ] **Step 6: Commit** `feat: add graphics runtime`.

---

### Task 8: Web interface

**Files:** Create `source/compiler/dump.ts`, `source/web/{index.html,style.css,main.ts,worker.ts,protocol.ts,canvas-surface.ts,console-buffer.ts}`, `scripts/{build,serve}.ts`, `source/tests/web.test.ts`

**Interfaces**
- Consumes: `compile`, `printAst`, `Symbols.table`, `printTac`, `printCode`, `Surface`, `Painter`, `start`
- Produces:
  - `type Phase = "tokens" | "ast" | "symbols" | "tac" | "optimized" | "asm"`; `dumps(c: Compilation): Record<Phase, string>` (empty string for stages not reached)
  - `ToWorker = { type: "run"; source: string; input: string; optimize: boolean; canvas: OffscreenCanvas }`
  - `FromWorker = { type: "compiled"; phases: Record<Phase, string>; errors: string } | { type: "output"; text: string } | { type: "runtimeError"; text: string } | { type: "done" }`
  - `class CanvasSurface implements Surface` over `OffscreenCanvasRenderingContext2D`
  - `class ConsoleBuffer { constructor(send: (text: string) => void, limit = 4096); write(text): void; flush(): void }` — sends when the buffer reaches `limit`; the worker also flushes after setup and each frame

Behaviour:
- Page: editor (`<textarea>`), example picker (bounce, mandelbrot, brief example), Run, Stop, Optimize checkbox, canvas, console, input textarea, tabs Tokens / AST / Symbols / TAC / Optimized / Target / Errors (TAC and Optimized also shown side by side), Save PNG button.
- Each Run terminates the old worker and creates a new canvas element and worker (a canvas can be transferred only once). Stop terminates the worker.
- `draw` is driven by `requestAnimationFrame` inside the worker. A runtime error ends the loop and is shown once.
- The console keeps only the last 100000 characters.
- Compile errors switch to the Errors tab. Text is inserted with `textContent`, never `innerHTML`. Controls have labels; tabs work from the keyboard.
- `build.ts`: `Bun.build` of `main.ts` and `worker.ts` into `dist/` with fixed names, copies HTML, CSS and examples, exits 1 on failure. `serve.ts`: `Bun.serve` serving `dist/` on port 3000. All paths in the page are relative (GitHub Pages sub-path).

- [ ] **Step 1: Write the failing tests**

```ts
const p = dumps(compile("int a = 1; print(a);", { optimize: true }));
for (const text of Object.values(p)) expect(text.length).toBeGreaterThan(0);
expect(dumps(compile("int = ;", { optimize: true })).asm).toBe("");

const sent: string[] = [];
const b = new ConsoleBuffer(t => sent.push(t), 4);
b.write("ab"); expect(sent).toEqual([]);
b.write("cd"); expect(sent).toEqual(["abcd"]);
b.write("e"); b.flush(); expect(sent).toEqual(["abcd", "e"]);
```

- [ ] **Step 2: Run `bun test`** — expect failure.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `bun test`, `bun run check`, `bun run build`** — expect pass and `dist/index.html`, `dist/main.js`, `dist/worker.js`.
- [ ] **Step 5: Check in a browser** (`bun run dev`, open `http://localhost:3000`): Mandelbrot draws; bounce animates; Run twice in a row works; `while (true) {}` and `while (true) print(1);` leave the page responsive and Stop ends them; a syntax error shows in Errors; no console errors. Save screenshots to `screenshots/`.
- [ ] **Step 6: Commit** `feat: add web interface`.

---

### Task 9: Phase output, test cases, README

**Files:** Create `source/tests/{cli,testcases}.test.ts`, `testcases/valid/*`, `testcases/invalid/*`, `README.md`; modify `cli.ts`

**Interfaces**
- Consumes: `main`, `dumps`
- Produces:
  - Flags `--tokens --ast --symbols --tac --opt --asm` print that stage under a heading; `--all` writes `tokens.txt ast.txt symbols.txt tac.txt optimized.txt asm.txt` to `outputs/<name>/`; `--no-run` stops after compiling. Stages reached before an error are still shown.
  - `testcases.test.ts`: one test per `.sk` file. Valid cases compare stdout with `name.out` (stdin from optional `name.in`) both optimized and `-O0`; invalid cases require non-zero exit and stderr equal to `name.err`. Writes input, expected, actual and status per case to `outputs/test-report.txt`.

Valid: `declarations` (brief example), `arithmetic`, `conditionals`, `loops`, `input`, `shapes`. Invalid: `lexical`, `syntax`, `semantic`, `runtime`.

- [ ] **Step 1: Write the failing tests** (`cli(...args)` calls `main` with discarding output and empty stdin; `empty` and `bad` are temp files, `bad` containing `x = 1;`)

```ts
expect(cli("no-such-file.sk")).toBe(64);
expect(cli()).toBe(64);
expect(cli(empty)).toBe(0);
expect(cli(bad)).toBe(1);
expect(cli("testcases/valid/declarations.sk", "--all", "--no-run")).toBe(0);
expect((await Bun.file("outputs/declarations/optimized.txt").text()).length).toBeGreaterThan(0);
```

- [ ] **Step 2: Run `bun test`** — expect failure.
- [ ] **Step 3: Implement**, and write the ten cases, checking each expected file by hand.
- [ ] **Step 4: Run `bun test` and `bun run check`** — expect pass with 10 of 10 cases.
- [ ] **Step 5: Write `README.md`**: requirements, `bun install` / `bun test` / `bun run dev` / `bun run build`, CLI flags, hosting `dist/`, language summary, built-in table, VM instruction set, folder layout.
- [ ] **Step 6: Commit** `feat: add phase output, test cases and README`.
