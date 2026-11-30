// A local variable must have a value on every path before it is read, as in Java.
import { expect, test } from "bun:test";
import { compile } from "../compiler/pipeline.ts";
import { run } from "./helpers.ts";

const messages = (source: string) =>
  compile(source, { optimize: false }).diagnostics.items.map((i) => `${i.kind}: ${i.message}`);

test.each([
  "void setup() { int u; println(u); }",
  "void setup() { String s; println(s.length()); }",
  "void setup() { for (int i = 0; i < 3; i++) { int k; k = (i == 0) ? 5 : k + 1; println(k); } }",
  "void setup() { int u; u += 1; }",
  "void setup() { int u; u++; }",
  "void setup() { int[] a; a[0] = 1; }",
  "void setup() { int u; if (millis() > 0) u = 1; println(u); }",
  "void setup() { int u; while (millis() < 0) u = 1; println(u); }",
  "void setup() { int u; for (; millis() < 0; u = 1) {} println(u); }",
  "void setup() { int u; switch (millis()) { case 1: u = 1; break; } println(u); }",
  "void setup() { int u; switch (millis()) { case 1: break; default: u = 1; } println(u); }",
  "void setup() { int u; while (true) { if (millis() > 0) break; u = 1; } println(u); }",
  "{ int u; println(u); }",
  "class A { void f() { A other; other.f(); } }",
])("rejects a read before assignment: %s", (source) => {
  const found = messages(source);
  expect(found.length).toBe(1);
  expect(found[0]).toMatch(/^semantic: '\w+' might not have been given a value/);
});

test.each([
  "void setup() { int u; u = 1; println(u); }",
  "void setup() { int u; if (millis() > 0) u = 1; else u = 2; println(u); }",
  "void setup() { int u; if (millis() > 0) u = 1; else return; println(u); }",
  "int f() { int u; if (millis() > 0) { u = 1; } else { return 0; } return u; }",
  "void setup() { int u; while (true) { u = 1; break; } println(u); }",
  "void setup() { int u; for (;;) { if (millis() >= 0) { u = 1; break; } } println(u); }",
  "void setup() { int u; switch (millis()) { case 1: u = 1; break; default: u = 2; } println(u); }",
  "void setup() { int u; switch (millis()) { case 1: case 2: u = 1; break; default: u = 2; break; } println(u); }",
  "void setup() { for (int i = 0; i < 3; i++) { int k; if (i > 0) { k = i; println(k); } } }",
  "void setup() { int u; for (int i = 0; i < 3; i++) { if (i > 0) continue; u = 1; println(u); } }",
  "void setup() { int u; u = 1; u += 2; u++; for (int v : new int[] {u}) println(v); }",
  // Globals and fields start at zero or null, as in Processing.
  "int g; String s; void setup() { println(g + s); }",
  "int a; print(a);",
])("accepts: %s", (source) => {
  expect(messages(source)).toEqual([]);
});

test("accepted programs still run", () => {
  expect(run("void setup() { int u; if (millis() >= 0) u = 7; else u = 8; println(u); }", true)).toBe("7\n");
});
