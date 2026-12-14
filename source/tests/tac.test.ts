import { expect, test } from "bun:test";
import { DivideByZero, evalOp, formatValue } from "../compiler/shared/op.ts";
import { printTac } from "../compiler/tac/tac.ts";
import { tac } from "./helpers.ts";

const init = (source: string) => printTac(tac(source).functions[0]!);

test("three-address code for the brief example", () => {
  expect(init("int a; int b; a = 10; b = a + 20 * 2; print(b);")).toBe(
    `a = 0
b = 0
a = 10
t1 = 20 * 2
t2 = a + t1
b = t2
param b
call print, 1
ret
`,
  );
});

test("while loop becomes labels and jumps", () => {
  expect(init("int i = 0; while (i < 3) { i = i + 1; }")).toBe(
    `i = 0
L1:
t1 = i < 3
ifFalse t1 goto L2
t2 = i + 1
i = t2
goto L1
L2:
ret
`,
  );
});

test("&& and || short-circuit with jumps, widening is explicit", () => {
  const text = init("boolean a = true; boolean b = a && !a; boolean c = a || b; float f = 1 + 2.5;");
  expect(text).toContain("ifFalse t1 goto");
  expect(text).toContain("= i2f 1");
});

test("arguments are evaluated before any param", () => {
  const lines = init("circle(1 + 2, 3, int(4.5) * 2);").trim().split("\n");
  const first = lines.findIndex((l) => l.startsWith("param"));
  expect(lines.slice(first, first + 3).every((l) => l.startsWith("param"))).toBe(true);
  expect(lines[first + 3]).toBe("call circle, 3");
});

test("setup and draw become their own functions; repeated names are told apart", () => {
  const p = tac("int x; void setup() { int x = 1; print(x); } void draw() {}");
  expect(p.functions.map((f) => f.name)).toEqual(["<init>", "setup", "draw"]);
  expect(printTac(p.functions[1]!)).toContain("x#1 = 1");
});

test("operators behave like Processing, not like JavaScript numbers", () => {
  expect(evalOp("iadd", 2147483647, 1)).toBe(-2147483648);
  expect(evalOp("imul", 100000, 100000)).toBe(1410065408);
  expect(evalOp("idiv", -7, 2)).toBe(-3);
  expect(evalOp("idiv", -2147483648, -1)).toBe(-2147483648);
  expect(evalOp("fadd", Math.fround(0.1), Math.fround(0.2))).toBe(Math.fround(0.3));
  expect(evalOp("f2i", NaN)).toBe(0);
  expect(evalOp("f2i", 1e20)).toBe(2147483647);
  expect(() => evalOp("imod", 1, 0)).toThrow(DivideByZero);
  expect(() => evalOp("idiv", 1, 0)).toThrow(DivideByZero);
});

test("values print like Processing", () => {
  expect(formatValue("float", Math.fround(0.1))).toBe("0.1");
  expect(formatValue("float", 2)).toBe("2.0");
  expect(formatValue("float", Infinity)).toBe("Infinity");
  expect(formatValue("boolean", 1)).toBe("true");
  expect(formatValue("color", -65536)).toBe("#FFFF0000");
});
