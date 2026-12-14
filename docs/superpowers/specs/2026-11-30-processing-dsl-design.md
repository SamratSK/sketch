# Design: a Processing-style graphics language and compiler

Status: approved and built (tiers 1 to 5). Website design: `DESIGN.md`.
Date: 2026-11-30.
Source brief: "Compiler Design, Alternative Assessment, Mini Project" (23CS5PECPD).

Working name: **Sketch**, files end in `.sk` (builder's placeholder, rename freely).

## Intent

A compiler for a graphics language modelled on https://processing.org/reference/,
for the course mini project, written and run on a web page. It should draw
shapes, animations and custom patterns such as the Mandelbrot set, and cover as
much of Processing as is practical. The author does not want the 6-week limit to
cap the scope.

## Goals

- The full pipeline the brief requires: lexer, parser, semantic analysis,
  symbol table, three-address code (TAC), optimization, target code, errors.
- Programs that read like Processing.
- A web page to write a program, run it, and inspect every compiler phase.
- Everything between source and screen is our own code: no parser generators,
  and no libraries apart from the page's text editor and panel layout.

## Non-goals

- Running real Processing sketches unchanged.
- A full IDE: no project files or debugger.
- A server: the compiler and virtual machine run in the browser.
- 3D (`box`, `sphere`, camera, lights, materials): it means writing a 3D
  renderer.
- Shaders, JSON/XML/Table, SVG shape loading (`PShape`), `try`/`catch`,
  `import`, interfaces, threads, window functions, `long`.

## Anti-goals

- Built-ins that do the interesting work (a `mandelbrot()` command).
- Many library functions on top of a compiler phase that is weak or missing.
  Marks go to the phases.
- Code the author cannot explain or modify in the viva.

## Constraints

- TypeScript, run, tested and bundled with Bun. Development dependencies only
  `typescript` and `@types/bun`; the page also uses `monaco-editor` and
  `dockview-core`.
- The brief *recommends* C/C++, Java or Python. TypeScript needs the faculty's
  agreement.
- Brief: at least 2 optimizations with before/after evidence; lexical, syntax
  and semantic errors reported separately; at least 5 valid and 3 invalid tests;
  code on GitHub.
- The brief's example (`int a; a = 10; print(a);`) must compile and run.

## Approaches

Language design:

| Approach | Trade-off |
|---|---|
| Turtle commands | Smallest, but weak for animation, pixels and semantic checks |
| Built-in effects (`mandelbrot();`) | Quick pictures, nothing to compile |
| Generate JavaScript | Fast output, weak "target code" |
| **Processing style, own virtual machine** (picked) | More work; natural animation, rich checks, clearly defined target |

Implementation language, for a web interface:

| Approach | Trade-off |
|---|---|
| C++ to WebAssembly | In the brief's list, but the author is not proficient enough to explain it |
| Java or Python | The author knows them, but connecting them to the browser is harder |
| **TypeScript with Bun** (picked) | One language for compiler and page; not in the brief's recommended list |

For breadth: **tiers** that each work end to end (picked) rather than one phase
at a time for the whole language, so there is always a demoable compiler.

## Pipeline

```
source -> Lexer -> tokens -> Parser -> AST -> Semantic analysis + symbol table
       -> TAC -> Optimizer -> TAC -> Code generator -> VM code -> VM -> canvas
```

- **Lexer:** hand-written; tracks line and column; comments `//` and `/* */`.
- **Parser:** hand-written recursive descent, precedence climbing for
  expressions. The grammar is written down as a CFG. After an error it skips to
  the next `;` or `}` so several errors are reported.
- **Semantic analysis:** scoped symbol table (global, function, block, later
  class) storing name, type, scope, slot. Functions are collected first so they
  can be called before they are declared.
- **TAC:** quadruples with labels and jumps.
- **Optimizer:** constant folding, constant and copy propagation, algebraic
  simplification, common-subexpression elimination (within a basic block),
  dead-code elimination. It can be turned off.
- **Target:** our own stack-machine instruction set, documented, with a text
  listing. Variables are numbered slots, not names. Built-ins are called through
  one instruction.
- **VM:** interprets the instructions. `int` wraps at 32 bits and `float` is
  32-bit, as in Processing.
- **Built-ins:** one table (name, parameter types, return type, implementation).
  Adding a shape means adding one entry. Drawing goes through a small surface
  interface: a canvas in the browser, a recorder in tests and the command line.

## Web interface

One static site with four routes (History API, not `#` addresses):

- `/`: what Sketch is, the stages and the examples.
- `/playground`: a workspace of movable, resizable panels: a Monaco editor
  themed from the site's colours with completion, hover, parameter help and
  errors as you type; canvas, console, an input box that supplies lines to
  `readInt`/`readFloat`, and files. Run, Stop and an optimization switch.
- `/compiler/<stage>`: the same kind of workspace, editor beside the stages,
  updating as you type: tokens as chips, the syntax tree, symbol cards, TAC and
  target code cards, a before and after comparison and error cards, each with a
  switch to the plain text the command line prints.
- `/reference/<section>`: the language and every built-in, read from the
  compiler's own tables, with search.

Running happens in a Web Worker, so an endless loop never freezes the page and
Stop ends it; the compiler views compile in the page, which always ends. Mouse and keyboard events (tier 3) are sent to the
worker. The build is static files that any static host, including GitHub Pages,
can serve.

A command-line entry runs the same compiler for tests and phase output.

## Language

Two program forms, as in Processing: plain top-level statements, or global
declarations plus functions (`setup`, `draw`, your own). Mixing is an error.

Deliberate differences from Processing (builder's calls):
- `color` is its own type, separate from `int`, so `fill(c)` and `fill(128)` are
  told apart by type.
- `int` converts to `float` automatically; the reverse needs `int(x)`.
- `readInt()` and `readFloat()` are added to cover the brief's input statement.

## Tiers

Each tier ends with all phases working and its tests passing.

1. **Core (meets the brief on its own).** `int float boolean color`, variables,
   arithmetic, relational and logical operators, `if`, `while`, `for`, `print`,
   `println`, read, `setup`, `draw`, `size`, `point line rect circle ellipse`,
   `background fill stroke noFill noStroke strokeWeight`, and the web page.
2. **Language.** Own functions and recursion, `return break continue switch`,
   `?:`, `++ -- += -= *= /=`, bitwise operators, `char`, `String`, `double`,
   `byte`, 1D and 2D arrays and array functions, math, trigonometry, `random`,
   `noise`, constants, conversions, string functions, `final`.
3. **Graphics and interaction.** Remaining 2D shapes, vertex shapes, curves,
   shape modes, caps and joins, transforms with `push`/`pop`, colour functions
   and `colorMode`, text and fonts, `width height frameCount frameRate`,
   `noLoop loop redraw exit delay`, mouse, keyboard, time.
4. **Images and files.** `PImage`, `image`, `tint`, `get set pixels[]`,
   `filter`, `blend`, `mask`, offscreen graphics, `blendMode`, `clip`, `save`,
   `saveFrame` (as downloads), loading files the user picks.
5. **Objects.** Classes, fields, methods, constructors, `new this null`,
   `PVector`, list and dictionary types, then `extends` and `super`.

GIF export is added whenever convenient after tier 1.

## Errors

Four kinds, each with line, column, the source line and a caret: lexical,
syntax, semantic, runtime (division by zero, bad input, array bounds, null). No
target code is produced if any compile error exists.

## Testing

`bun test` runs unit tests and the programs in `testcases/`, each with expected
output or expected error, and writes a report. Every valid program runs with and
without optimization; printed output and the recorded drawing calls must match.
The optimizer must not remove calls with effects (such as `random`) or fold away
a division by zero.

## Folder layout

As in the brief: `source/`, `testcases/`, `outputs/`, `screenshots/`,
`README.md`, `report.pdf`. The Java starter (`src/`, `out/`, `justfile`) is
removed.

## Left to the builder

File and type names, instruction names, page styling, exact error wording.
