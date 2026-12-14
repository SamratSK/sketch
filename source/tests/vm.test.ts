import { expect, test } from "bun:test";
import { printCode } from "../compiler/codegen/code.ts";
import { compile } from "../compiler/pipeline.ts";
import { RuntimeError } from "../compiler/vm/vm.ts";
import { run } from "./helpers.ts";

test("runs the brief example", () => {
  expect(run("int a; int b; a = 10; b = a + 20 * 2; print(b);")).toBe("50");
});

test("loops, conditions and printing", () => {
  expect(run("for (int i = 0; i < 3; i = i + 1) print(i);")).toBe("012");
  expect(run("int i = 0; while (i < 4) { if (i % 2 == 0) println(i); else println(i * 10); i = i + 1; }")).toBe("0\n10\n2\n30\n");
  expect(run("println(2.0 * 3); println(true); println(#FF0000); println(color(0, 0, 255)); println();")).toBe(
    "6.0\ntrue\n#FFFF0000\n#FF0000FF\n\n",
  );
});

test("input, widening and conversions", () => {
  expect(run("float x = readInt(); print(x / 2);", false, "5\n")).toBe("2.5");
  expect(run("print(readFloat() + 1); print(int(7.9));", false, " 1.5 \n")).toBe("2.57");
});

test("&& skips the right side", () => {
  expect(run("int z = 0; print(z != 0 && 1 / z > 0);")).toBe("false");
});

test.each([
  ["int z = 0;\nprint(1 / z);", ""],
  ["int z = 0;\nprint(1 % z);", ""],
  ["\nprint(readInt());", "abc\n"],
  ["\nprint(readInt());", ""],
  ["\nprint(readInt());", "99999999999\n"],
  ["\nprint(readFloat());", "1.5.2\n"],
])("runtime error with a line: %s", (source, input) => {
  let caught: unknown;
  try {
    run(source, false, input);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(RuntimeError);
  expect((caught as RuntimeError).pos.line).toBe(2);
});

test("no target code when there is a compile error", () => {
  expect(compile("x = 1;", { optimize: false }).code).toBeUndefined();
  expect(compile("int = 1;", { optimize: false }).checked).toBeUndefined();
});

test("target code listing names instructions and variables", () => {
  const listing = printCode(compile("int a = 2; print(a * 3);", { optimize: false }).code!);
  for (const text of ["PUSH", "STORE", "; a", "imul", "CALLB print(int)", "RET"]) expect(listing).toContain(text);
});
