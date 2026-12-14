import { expect, test } from "bun:test";
import { check } from "../compiler/semantic/checker.ts";
import { Diagnostics } from "../compiler/shared/diagnostics.ts";
import { parseSource } from "./helpers.ts";

function checked(source: string) {
  const diags = new Diagnostics();
  const program = parseSource(source, diags);
  expect(diags.items).toEqual([]); // the test source must parse
  return { result: check(program, diags), diags };
}

test.each([
  "int a; int b; a = 10; b = a + 20 * 2; print(b);",
  "float x = 1; { int x = 2; } circle(x, 1, 2); color c = #FF0000; fill(c); fill(0);",
  "float x; void setup() { size(10,10); } void draw() { x = x + 1; }",
  "int a = 3; { int b = a; } { int b = 1; } boolean t = a > 2 && true;",
])("accepts: %s", (source) => {
  expect(checked(source).diags.items).toEqual([]);
});

test.each([
  "x = 1;", "int a; int a;", "int a = a;", "{ int a; } a = 1;", "int a = 1.5;",
  "boolean b = 1;", "color c = 5;", "if (1) {}", "int a = true + 1;", "circle(1, 2);",
  "nope();", "void draw() {} int a; a = 1;", "void setup(int a) {}", "void setup() {} void setup() {}",
  "color c = #000000 + 1;", "int a = print(1);", "void setup() {} void draw() { setup(); }",
])("one semantic error: %s", (source) => {
  expect(checked(source).diags.items.map((i) => i.kind)).toEqual(["semantic"]);
});

test("symbol table keeps every symbol with a distinct slot", () => {
  const { result } = checked("int a; { float a; }");
  expect(result.symbols.all.map((s) => [s.global, s.slot])).toEqual([[true, 0], [false, 0]]);
  expect(result.symbols.table()).toContain("float");
});
