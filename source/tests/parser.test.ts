import { expect, test } from "bun:test";
import { printAst } from "../compiler/parser/ast-printer.ts";
import { Diagnostics } from "../compiler/shared/diagnostics.ts";
import { parseSource } from "./helpers.ts";

test("builds a tree that respects precedence", () => {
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
`,
  );
  expect(d.items).toEqual([]);
});

test("parses functions, control flow and several declarators", () => {
  const d = new Diagnostics();
  const p = parseSource("int a, b = 1; void draw() { for (int i = 0; i < 3; i = i + 1) if (i > 0) a = i; else b = i; }", d);
  expect(d.items).toEqual([]);
  expect(p.statements.map((s) => s.kind)).toEqual(["varDecl", "varDecl"]);
  expect(p.functions.map((f) => f.name)).toEqual(["draw"]);
});

test("recovers and reports two separate errors", () => {
  const d = new Diagnostics();
  parseSource("int = 3;\nfloat y = ;\nint z;", d);
  expect(d.items.map((i) => i.pos.line)).toEqual([1, 2]);
});

test.each(["void setup() {", "}", "if (a) int x;", "x = (1 + ;", "for (;;", ") ) )", "a b c d e f g h ".repeat(20), "{{{{"])(
  "terminates with a syntax error: %s",
  (bad) => {
    const d = new Diagnostics();
    parseSource(bad, d);
    expect(d.items.length).toBeGreaterThan(0);
    expect(d.items.length).toBeLessThanOrEqual(20);
    expect(d.items[0]!.kind).toBe("syntax");
  },
);

test("very deep nesting is reported instead of crashing", () => {
  const d = new Diagnostics();
  parseSource("int a = " + "(".repeat(100000) + "1" + ")".repeat(100000) + ";", d);
  expect(d.items[0]!.message).toContain("nested too deeply");
});
