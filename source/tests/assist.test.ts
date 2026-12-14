// What the editor offers while a program is being typed, so often unfinished.
import { expect, test } from "bun:test";
import { completions, definitionAt, hoverAt, signatureAt } from "../web/assist.ts";

/** Splits source at "|", the cursor, into the source and its line and column. */
function at(marked: string): [string, number, number] {
  const before = marked.slice(0, marked.indexOf("|")).split("\n");
  return [marked.replace("|", ""), before.length, before[before.length - 1]!.length + 1];
}
const labels = (marked: string) => completions(...at(marked)).map((s) => s.label);
const find = (marked: string, label: string) => completions(...at(marked)).find((s) => s.label === label);

test("offers built-ins, keywords, system values, constants and snippets", () => {
  const found = labels("void setup() {\n  ci|\n}");
  for (const name of ["circle", "int", "for", "mouseX", "PI", "ArrayList", "PVector"]) expect(found).toContain(name);
  expect(find("void setup() { ci| }", "circle")!.insert).toStartWith("circle(");
  expect(found.filter((l) => l === "circle").length).toBe(1);
});

test("offers variables only where they can be used", () => {
  const source = (body: string) => `int total;
void helper(int amount) { int inside = 1; }
void setup() {
  for (int i = 0; i < 3; i++) { int deep; }
  int local = 2;
  ${body}
}`;
  const found = labels(source("|"));
  for (const name of ["total", "local", "helper", "setup"]) expect(found).toContain(name);
  for (const name of ["amount", "inside", "i", "deep"]) expect(found).not.toContain(name);
  expect(labels("void f(int amount, float b) { | }")).toContain("b");
  expect(labels("void f() { for (int i = 0; i < 3; i++) { | } }")).toContain("i");
  expect(labels("int a = 1, b, c = 2;\n|")).toEqual(expect.arrayContaining(["a", "b", "c"]));
});

test("offers nothing inside comments and strings", () => {
  expect(labels("// cir|")).toEqual([]);
  expect(labels('println("cir|");')).toEqual([]);
  expect(labels("/* a\n cir|")).toEqual([]);
});

test("offers the members of a value after a dot", () => {
  expect(labels('String s = "hi";\ns.|')).toEqual(expect.arrayContaining(["length", "charAt", "substring"]));
  expect(labels('String s = "hi";\ns.sub|')).not.toContain("circle");
  expect(labels("int[] a = new int[2];\na.|")).toEqual(["length"]);
  expect(labels("ArrayList<String> names;\nnames.get(0).|")).toContain("charAt");
  expect(labels("IntList n;\nn.|")).toEqual(expect.arrayContaining(["add", "get", "size", "sum"]));
  expect(labels("PVector p;\np.|")).toEqual(expect.arrayContaining(["x", "add", "mag"]));
  expect(labels("PVector.|")).toEqual(expect.arrayContaining(["fromAngle", "random2D"]));
  expect(labels("PVector.|")).not.toContain("x");
  expect(labels("PVector p;\np.|")).not.toContain("fromAngle"); // belongs to the class
  expect(labels("PImage img;\nimg.|")).toEqual(expect.arrayContaining(["width", "get", "filter"]));
  expect(labels('"text".|')).toContain("length");
});

test("knows the members of the program's own classes, inherited ones too", () => {
  const source = `class Shape { float x; void move() {} }
class Ball extends Shape { float radius; String name() { return ""; } void show() { this.| } }
Ball[] balls = new Ball[3];`;
  expect(labels(source)).toEqual(expect.arrayContaining(["x", "move", "radius", "name", "show"]));
  const outside = source.replace("this.|", "") + "\nballs[0].name().|";
  expect(labels(outside)).toContain("charAt");
  expect(labels(source.replace("this.|", "|"))).toEqual(expect.arrayContaining(["radius", "x", "move"]));
});

test("hover explains built-ins, values and the program's own names", () => {
  const circle = hoverAt(...at("cir|cle(1, 2, 3);"))!;
  expect(circle.code[0]).toMatch(/^circle\(float \w+, float \w+, float \w+\)/);
  expect(circle.doc!.length).toBeGreaterThan(10);
  expect([circle.start, circle.end]).toEqual([1, 7]);
  expect(hoverAt(...at("print(mouse|X);"))!.code).toEqual(["int mouseX"]);
  expect(hoverAt(...at("int total;\nprint(tot|al);"))!.code).toEqual(["int total"]);
  expect(hoverAt(...at("float half(float v) { return v / 2; }\nha|lf(1);"))!.code).toEqual(["float half(float v)"]);
  expect(hoverAt(...at('String s;\ns.char|At(0);'))!.code[0]).toContain(".charAt(int");
  expect(hoverAt(...at("// cir|cle"))).toBeUndefined();
  expect(hoverAt(...at("i|f (true) {}"))).toBeUndefined();
});

test("shows the parameters of the call being typed", () => {
  const help = signatureAt(...at("fill(255, |"))!;
  expect(help.param).toBe(1);
  expect(help.signatures[help.active]!.params.length).toBeGreaterThan(1);
  expect(signatureAt(...at("circle(max(1, 2), |"))!.signatures[0]!.label).toStartWith("circle(");
  expect(signatureAt(...at("circle(max(1, |"))!.signatures[0]!.label).toStartWith("max(");
  expect(signatureAt(...at('String s;\ns.substring(1, |'))!.param).toBe(1);
  expect(signatureAt(...at("float half(float v) { return v; }\nhalf(|"))!.signatures.map((s) => s.label)).toEqual([
    "float half(float v)",
  ]);
  expect(signatureAt(...at("new PVector(1, |"))!.signatures[0]!.label).toStartWith("new PVector(");
  expect(signatureAt(...at("if (|"))).toBeUndefined();
  expect(signatureAt(...at("circle(1, 2, 3);|"))).toBeUndefined();
});

test("finds where a name was declared", () => {
  expect(definitionAt(...at("int total;\nvoid setup() { total| = 1; }"))).toEqual({ line: 1, col: 5, length: 5 });
  expect(definitionAt(...at("void f(int a) {}\nvoid g(int a) { a|++; }"))).toEqual({ line: 2, col: 12, length: 1 });
  expect(definitionAt(...at("class B { float size; }\nB b;\nb.si|ze = 1;"))).toEqual({ line: 1, col: 17, length: 4 });
  expect(definitionAt(...at("cir|cle(1, 2, 3);"))).toBeUndefined();
});

test("broken programs never make it fail", () => {
  for (const source of ["class {", "int a = ;\n}}}}", "a.b.c.|", ").|", "].|", "new .|", "f(((|", '"unclosed |']) {
    const place = at(source.includes("|") ? source : source + "|");
    expect(() => [completions(...place), hoverAt(...place), signatureAt(...place), definitionAt(...place)]).not.toThrow();
  }
});
