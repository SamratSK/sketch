# Sketch

A small Processing-style graphics language, with a compiler and virtual machine
written in TypeScript, and a web page to write, run and inspect programs.

## Requirements

[Bun](https://bun.com) 1.4 or later. A current Chrome, Edge or Firefox.

## Install, test, run

```
bun install
bun test          # unit tests and every program in testcases/
bun run check     # type check
bun run dev       # build and serve http://localhost:3000
bun run build     # static site in dist/ (any static host, e.g. GitHub Pages)
```

`bun test` writes the input / expected / actual table to `outputs/test-report.txt`.

## Command line

```
bun run sketch <file.sk> [flags]
```

| Flag | Meaning |
|---|---|
| `--tokens --ast --symbols --tac --opt --asm` | print that phase |
| `--all` | write every phase to `outputs/<name>/` |
| `--no-run` | compile only |
| `-O0` | do not optimize |
| `--frames N` | number of `draw()` calls (default 1) |
| `--draw` | print the drawing calls |

`readInt()` and `readFloat()` read piped input: `echo 5 | bun run sketch p.sk`.
Exit status: 0 ok, 1 compile error, 2 runtime error, 64 usage.

## Pipeline

| Phase | File in `source/compiler/` |
|---|---|
| Lexical analysis | `lexer.ts` |
| Syntax analysis (grammar: `docs/grammar.md`) | `parser.ts`, `ast.ts` |
| Semantic analysis and symbol table | `checker.ts`, `symbols.ts` |
| Three-address code | `tacgen.ts`, `tac.ts` |
| Optimization | `optimizer.ts` |
| Target code | `codegen.ts`, `code.ts` |
| Virtual machine | `vm.ts` |
| Built-in functions | `builtins.ts` |

Drawing lives in `source/runtime/`; the web page in `source/web/`.

## Language

```
float x;                       // global

void setup() { size(400, 300); }

void draw() {
  background(26);
  circle(x, 150, 40);
  x = x + 2;
}
```

A program is either plain statements, or global declarations with `setup()` and
`draw()`. Types: `int`, `float`, `boolean`, `color` (`#RRGGBB`). Statements:
declaration, assignment, `if`/`else`, `while`, `for`, call. Operators:
`+ - * / %`, `< <= > >= == !=`, `&& || !`. `int` converts to `float`
automatically; use `int(x)` for the other direction.

The web page lists every built-in function.

## Optimizations

Constant folding, constant and copy propagation, algebraic simplification,
common-subexpression elimination (within a basic block) and dead-code
elimination.

## Target machine

A stack machine with numbered variable slots.

| Instruction | Effect |
|---|---|
| `PUSH n` | push a constant |
| `LOAD s` / `STORE s` | push slot `s` / pop into slot `s` |
| `POP` | discard the top value |
| `ALU op` | pop one or two values, apply `op`, push the result |
| `JMP a` / `JZ a` | jump / pop and jump if zero |
| `CALLB f` | pop the arguments, call built-in `f`, push any result |
| `RET` | leave the function |

## Errors

Lexical, syntax, semantic and runtime errors each show line, column, the source
line and a caret. No target code is produced if compilation fails.

## Folders

```
source/       compiler, runtime, web page, tests
testcases/    valid, invalid and example programs
outputs/      generated phase dumps and test report
screenshots/  pictures of the web page
docs/         grammar, design and plans
scripts/      build and local server
```
