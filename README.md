<p align="center">
  <img src="docs/banner.svg" alt="Sketch: a small graphics language, its compiler and its virtual machine" width="100%">
</p>

<p align="center">
  <a href="https://samratsk.github.io/sketch/"><b>Live site</b></a> ·
  <a href="https://samratsk.github.io/sketch/playground">Playground</a> ·
  <a href="https://samratsk.github.io/sketch/compiler">Compiler stages</a> ·
  <a href="https://samratsk.github.io/sketch/reference">Reference</a> ·
  <a href="docs/grammar.md">Grammar</a>
</p>

Sketch is a small graphics language with its own compiler and virtual machine,
written in TypeScript for a compiler design course. Programs draw shapes,
animations and patterns. The web page runs them and shows what each compiler
stage made along the way.

No parser generators and no runtime libraries are used to compile or run a
program: lexer, parser, semantic analysis, three-address code, optimizer, code
generator and virtual machine are all in [`source/compiler/`](source/compiler).

## A look around

![Playground: the editor beside the canvas, drawing the Mandelbrot set](screenshots/playground.jpg)

![Compiler stages: the syntax tree above the optimizer's before and after](screenshots/compiler-stages.jpg)

![Reference: every built-in with a description](screenshots/reference.jpg)

## What it does

- **Every stage, visible.** Tokens, syntax tree, symbol table, three-address
  code, optimization, target code and errors, as chips, cards and trees or as
  plain text. They update as you type.
- **A workspace like a code editor.** Drag, split, resize and maximise panels.
- **An editor that helps.** Suggestions, descriptions on hover, parameter help,
  go to declaration and errors underlined as you type.
- **Nearly 400 built-ins.** Shapes, colour, transforms, text, images, mouse,
  keyboard, files, strings, lists and maps.
- **A command line** that prints any stage.

## The language

```java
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

- **Types:** `boolean byte char color int float double String`, arrays, classes
  with inheritance, `ArrayList<T>`, `HashMap<K,V>`, `IntList`, `FloatList`,
  `StringList`, `IntDict`, `FloatDict`, `StringDict`, `PVector`, `PImage`,
  `PGraphics`, `PFont`, `PrintWriter`, `BufferedReader`.
- **Statements:** `if`, `while`, `for`, `for (x : list)`, `switch`, `break`,
  `continue`, `return`, all assignment operators, `++ --`.

## Run it yourself

Needs [Bun](https://bun.com) 1.4 or later and a current Chrome, Edge or Firefox.

```bash
bun install
bun run dev       # build and serve http://localhost:3000
bun test          # unit tests and every program in testcases/
bun run check     # type check
bun run build     # static site in dist/
```

`bun test` writes an input, expected and actual table to
`outputs/test-report.txt`.

### Command line

```bash
bun run sketch testcases/valid/arithmetic.sk --tac --opt
```

| Flag | Meaning |
|---|---|
| `--tokens --ast --symbols --tac --opt --asm` | print that stage |
| `--all` | write every stage to `outputs/<name>/` |
| `--no-run` | compile only |
| `-O0` | do not optimize |
| `--frames N` | number of `draw()` calls (default 1) |
| `--draw` | print the drawing calls |

`readInt()`, `readFloat()` and `readString()` read piped input:
`echo 5 | bun run sketch program.sk`. The command line has no screen: drawing is
only recorded (see `--draw`) and images cannot be loaded. Exit status: 0 ok,
1 compile error, 2 runtime error, 64 usage.

## How it is built

```
source -> lexer -> parser -> semantic analysis -> three-address code
       -> optimizer -> code generator -> virtual machine -> canvas
```

| Phase | Folder in `source/compiler/` |
|---|---|
| Lexical analysis | `lexer/`: tokens and the lexer |
| Syntax analysis ([grammar](docs/grammar.md)) | `parser/`: syntax tree, recursive descent parser, tree printer |
| Semantic analysis and symbol table | `semantic/`: checker, definite assignment, classes, symbols |
| Three-address code | `tac/` |
| Optimization | `optimizer/` |
| Target code | `codegen/`: instruction set and code generator |
| Virtual machine | `vm/`: the machine and what a running program holds |
| Built-in functions | `builtins/`, with `library.ts` (PVector, written in Sketch) |
| Used by several phases | `shared/`: errors, types, operations |

`pipeline.ts` runs the phases in order and `dump.ts` prints what each one made.
Drawing, images and program state are in `source/runtime/`; the web page is in
`source/web/`.

### Optimizations

Constant folding, constant and copy propagation, algebraic simplification,
common-subexpression elimination (within a basic block) and dead-code
elimination. Calling a function of the program forgets what was known about
global variables; array elements and fields are never remembered.

### Target machine

A stack machine. Global variables and the current function's locals are numbered
slots.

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

### Errors

Lexical, syntax, semantic and runtime errors each show the line, column, source
line and a caret. No target code is produced if compilation fails.

## Rules and limits

- `color` is its own type: `fill(c)` and `fill(128)` are told apart by type.
- `==` on two Strings compares their text.
- `readInt()`, `readFloat()` and `readString()` read the input panel.
- Files are chosen on the page; saved files are offered as downloads.
- Lists use one set of methods: `IntList` is `ArrayList<int>`.
- Not included: 3D, shaders, `PShape`, JSON, XML, tables, exceptions,
  interfaces, `import`, threads, window functions, `long`, static fields,
  `do`-`while`, `Object`, nested classes, casts to a class, the `f` suffix on
  numbers.
- `bezierDetail()`, `curveDetail()`, `smooth()` and `noSmooth()` do nothing.
- `blendMode()` has no `SUBTRACT` or `REPLACE` (`blend()` has both).

## The web page

| Address | Page |
|---|---|
| `/` | start page |
| `/playground` | editor, canvas, console, input and files |
| `/compiler/<stage>` | editor and one panel per stage: `tokens ast symbols tac optimization target errors` |
| `/reference/<section>` | the language and every built-in, with search |

The addresses are real paths, handled by a small router on the History API. The
page uses two libraries, [Monaco](https://microsoft.github.io/monaco-editor/)
for the editor and [Dockview](https://dockview.dev/) for the panels. Neither
takes any part in compiling.

## Publishing

`.github/workflows/pages.yml` type checks, tests, builds and publishes the site
to GitHub Pages on every push to `main`. Turn it on once under **Settings →
Pages → Source: GitHub Actions**.

## Folders

```
source/       compiler, runtime, web page, tests
testcases/    valid, invalid and example programs
screenshots/  pictures of the web page
docs/         grammar, design, plans and the banner
scripts/      build and local server
```

## Credits

Noto Sans and Fira Code are used under the SIL Open Font License. Monaco and
Dockview are MIT licensed. The leaf images are AI-generated.
