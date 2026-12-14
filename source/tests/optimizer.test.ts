import { expect, test } from "bun:test";
import { optimize } from "../compiler/optimizer/optimizer.ts";
import { printTac } from "../compiler/tac/tac.ts";
import { run, tac } from "./helpers.ts";

const opt = (source: string) => printTac(optimize(tac(source)).functions[0]!);

test("folds, propagates and removes dead code", () => {
  expect(opt("int a; int b; a = 10; b = a + 20 * 2; print(b);")).toBe("param 50\ncall print, 1\nret\n");
});

test("removes a common subexpression", () => {
  const text = opt("int a = readInt(); int b = readInt(); print(a * b); print(a * b);");
  expect(text.split("\n").filter((l) => l.includes("*")).length).toBe(1);
});

test("simplifies algebra on ints", () => {
  expect(opt("int a = readInt(); print(a * 1 + 0);")).not.toMatch(/[*+]/);
  expect(opt("int a = readInt(); print(a * 0);")).toContain("param 0");
});

test("does not apply int-only identities to floats", () => {
  expect(opt("float x = readFloat(); print(x * 0);")).toContain("*");
});

test("keeps code that can trap or has effects", () => {
  expect(opt("int z = 0; int q = 1 / z;")).toContain("/");
  expect(opt("int a = readInt();")).toContain("readInt");
});

test("removes branches that can never run", () => {
  const text = opt("if (1 > 2) { print(111); } print(2);");
  expect(text).not.toContain("111");
  expect(text).not.toContain("goto");
});

test("does not change the input program", () => {
  const program = tac("int a = 2 * 3; print(a);");
  const before = printTac(program.functions[0]!);
  optimize(program);
  expect(printTac(program.functions[0]!)).toBe(before);
});

test.each([
  "int i = 0; int s = 0; while (i < 4) { s = s + i; i = i + 1; } print(s); print(i);",
  "int a = 1; if (readInt() > 0) { a = 2; } print(a);",
  "int a = 5; int b = a; a = 7; print(b); print(a + b);",
  "float x = 0.0; print(1.0 / x); print(x * 0);",
  "float z = -0.0; float p = 0.0; print(1 / z); print(1 / p);",
  "int a = readInt(); int c = a + 2; a = 9; print(a + 2); print(c);",
  "int x = 1; x = x + x; x = x + x; print(x);",
  "boolean t = true; for (int i = 0; i < 3; i = i + 1) { t = !t; print(t && i > 0); }",
  "int n = 0; while (n < 3) { int k = n * 2; print(k); n = n + 1; } print(2147483647 + 1);",
])("same behaviour with and without optimization: %s", (source) => {
  expect(run(source, true, "1\n")).toBe(run(source, false, "1\n"));
});
