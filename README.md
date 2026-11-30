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

`readInt()`, `readFloat()` and `readString()` read piped input:
`echo 5 | bun run sketch p.sk`. The command line has no screen: drawing is only
recorded (see `--draw`) and images cannot be loaded.
Exit status: 0 ok, 1 compile error, 2 runtime error, 64 usage.

## Pipeline

| Phase | File in `source/compiler/` |
|---|---|
| Lexical analysis | `lexer.ts` |
| Syntax analysis (grammar: `docs/grammar.md`) | `parser.ts`, `ast.ts` |
| Semantic analysis and symbol table | `checker.ts`, `assigned.ts`, `symbols.ts` |
| Three-address code | `tacgen.ts`, `tac.ts` |
| Optimization | `optimizer.ts` |
| Target code | `codegen.ts`, `code.ts` |
| Virtual machine | `vm.ts` |
| Classes and types | `classes.ts`, `types.ts`, `library.ts` (PVector, written in Sketch) |
| Built-in functions | `builtins/` |

Drawing, images and program state live in `source/runtime/`; the web page in
`source/web/`.

## Language

```
class Ball {
  float x, speed = 2;
  void move() { x = (x + speed) % width; }
}

Ball[] balls = new Ball[3];

void setup() {
  size(400, 300);
  for (int i = 0; i < balls.length; i++) {
    balls[i] = new Ball();
    balls[i].x = i * 100;
  }
}

void draw() {
  background(26);
  for (Ball b : balls) { b.move(); circle(b.x, 150, 30); }
}
```

A program is either plain statements, or global declarations with `setup()`,
`draw()` and mouse or keyboard callbacks.

- **Types:** `boolean byte char color int float double String`, arrays,
  classes with inheritance, `ArrayList<T>`, `HashMap<K,V>`, `IntList`,
  `FloatList`, `StringList`, `IntDict`, `FloatDict`, `StringDict`, `PVector`,
  `PImage`, `PGraphics`, `PFont`, `PrintWriter`, `BufferedReader`.
- **Statements:** `if`, `while`, `for`, `for (x : list)`, `switch`, `break`,
  `continue`, `return`, all assignment operators, `++ --`.
- **Library:** math, random and noise, strings, arrays, 2D shapes and curves,
  transforms, colour, text, images and pixels, mouse, keyboard, time, files.

The web page lists every built-in function. The grammar is in
`docs/grammar.md`.

### Differences from Processing

- `color` is its own type: `fill(c)` and `fill(128)` are told apart by type.
- `==` on two Strings compares their text.
- `readInt()`, `readFloat()` and `readString()` read the input box.
- Files are chosen on the page; saved files are offered as downloads.
- Lists use one set of methods: `IntList` is `ArrayList<int>`.
- Not included: 3D, shaders, `PShape`, JSON, XML, tables, exceptions,
  interfaces, `import`, threads, window functions, `long`, static fields,
  `do`-`while`, `Object`, nested classes, casts to a class, the `f` suffix on
  numbers.
- `bezierDetail()`, `curveDetail()`, `smooth()` and `noSmooth()` do nothing.
- `blendMode()` has no `SUBTRACT` or `REPLACE` (`blend()` has both).

## Optimizations

Constant folding, constant and copy propagation, algebraic simplification,
common-subexpression elimination (within a basic block) and dead-code
elimination. Calling a function of the program forgets what was known about
global variables; array elements and fields are never remembered.

## Target machine

A stack machine. Global variables and the current function's locals are
numbered slots.

| Instruction | Effect |
|---|---|
| `PUSH v` | push a constant |
| `LOAD s` / `STORE s` | push local slot `s` / pop into it |
| `GLOAD s` / `GSTORE s` | the same for a global slot |
| `POP` | discard the top value |
| `ALU op` | pop one or two values, apply `op`, push the result |
| `JMP a` / `JZ a` | jump / pop and jump if zero |
| `CALLB f` | pop the arguments, call built-in `f`, push any result |
| `CALL f n` | pop `n` arguments, run function `f` in a new frame |
| `CALLV key n` | the same, with the first argument's class choosing the method |
| `RET` / `RETV` | leave the function, without or with a value |
| `NEWARR t n` / `ARRLIT n` | new array from `n` sizes / from `n` elements |
| `ALOAD` / `ASTORE` | read / write an array element |
| `NEW c` | new object of class `c` |
| `GETF i` / `PUTF i` | read / write field `i` |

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
