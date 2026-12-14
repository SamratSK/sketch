// Behaviour of the full language. Every program runs with and without the
// optimizer and must print the same thing.
import { describe, expect, test } from "bun:test";
import { compile } from "../compiler/pipeline.ts";
import { RuntimeError } from "../compiler/vm/vm.ts";
import { run } from "./helpers.ts";

const lines = (...parts: unknown[]) => parts.map((p) => `${p}\n`).join("");

const PROGRAMS: [string, string, string][] = [
  ["functions and recursion", `
    int fib(int n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }
    void setup() { println(fib(15)); }`, lines(610)],
  ["overloading, widening and early return", `
    float half(float x) { return x / 2; }
    String half(String s) { return s.substring(0, s.length() / 2); }
    void setup() { println(half(5)); println(half("abcdef")); }`, lines("2.5", "abc")],
  ["functions change globals", `
    int count = 0;
    void bump() { count++; }
    void setup() { int before = count; bump(); bump(); println(before + " " + count); }`, lines("0 2")],
  ["compound assignment and increments", `
    int a = 10; a += 5; a -= 3; a *= 2; a /= 5; a %= 3; println(a);
    int i = 0; println(i++); println(++i); println(i--); println(i);
    int n = 5; n += 2.9; println(n);`, lines(1, 0, 2, 2, 1, 7)],
  ["bitwise operators and ternary", `
    println((12 & 10) + " " + (12 | 10) + " " + (12 ^ 10) + " " + (~5) + " " + (1 << 4) + " " + (-16 >> 2) + " " + (-16 >>> 28));
    int x = 5; println(x > 3 ? "big" : "small");`, lines("8 14 6 -6 16 -4 15", "big")],
  ["break, continue and nested loops", `
    for (int i = 0; i < 10; i++) { if (i == 2) continue; if (i == 5) break; print(i); } println();
    int k = 0; while (true) { k++; if (k > 3) break; } println(k);`, lines("0134", 4)],
  ["switch with fall through", `
    for (int i = 0; i < 4; i++) {
      switch (i) { case 0: print("a"); break; case 1: case 2: print("b"); break; default: print("z"); }
    }
    char c = 'q'; switch (c) { case 'q': println("!"); break; }`, "abbz!\n"],
  ["char, byte, double, long text", `
    char c = 'A'; c++; println(c); println(c + 1); println(char(97));
    byte b = byte(200); println(b);
    double d = 1; d = d / 3; println(d > 0.333333 && d < 0.333334);
    println(int("42") + 1); println(float("2.5") * 2); println(str(7) + str(true));`,
    lines("B", 67, "a", -56, true, 43, "5.0", "7true")],
  ["strings", `
    String s = "Hello, " + "world"; println(s); println(s.length()); println(s.charAt(0)); println(s.indexOf("world"));
    println(s.toUpperCase()); println(s.substring(7)); println(s.equals("x") || s == "Hello, world");
    String[] parts = split("a,b,c", ','); println(join(parts, "-")); println(trim("  hi  ") + "!");
    println(nf(7, 3)); println(nf(3.14159, 1, 2)); println(nfc(1234567)); println("tab\\tq\\"uote\\"");`,
    lines("Hello, world", 12, "H", 7, "HELLO, WORLD", "world", true, "a-b-c", "hi!", "007", "3.14", "1,234,567", 'tab\tq"uote"')],
  ["arrays", `
    int[] a = new int[5]; for (int i = 0; i < a.length; i++) a[i] = i * i; println(a[4] + " " + a.length);
    int[] b = {3, 1, 2}; b = sort(b); println(join(str(b), ",")); b = append(b, 9); println(b.length + " " + b[3]);
    int total = 0; for (int v : b) total += v; println(total);
    float[][] g = new float[3][4]; g[2][3] = 1.5; println(g[2][3] + g[0][0]); println(g.length * g[0].length);
    String[] names = new String[] {"x", "y"}; names = reverse(names); println(names[0]);
    int[] c = a; c[0] = 99; println(a[0]); a[1] += 10; a[2]++; println(a[1] + " " + a[2]);
    int[][] t = {{1, 2}, {3}}; println(t[0][1] + t[1][0]);`,
    lines("16 5", "1,2,3", "4 9", 15, "1.5", 12, "y", 99, "11 5", 5)],
  ["math, constants and final", `
    println(abs(-3) + " " + max(2, 7) + " " + min(2.5, 1) + " " + sq(4) + " " + sqrt(81));
    println(floor(2.7) + " " + ceil(2.1) + " " + round(2.5) + " " + constrain(12, 0, 10));
    println(map(5, 0, 10, 100, 200) + " " + lerp(0, 10, 0.25) + " " + dist(0, 0, 3, 4));
    println(pow(2, 10)); println(PI > 3.14 && TWO_PI > 6.28); println(abs(sin(HALF_PI) - 1) < 0.0001);
    final int N = 3; println(N * N); println(max(new int[] {4, 9, 1}));`,
    lines("3 7 1.0 16 9.0", "2 3 3 10", "150.0 2.5 5.0", "1024.0", true, true, 9, 9)],
  ["conversions to text bases", `println(hex(255, 2)); println(unhex("FF")); println(binary(5, 4)); println(unbinary("101"));`,
    lines("FF", 255, "0101", 5)],
  ["classes, methods and constructors", `
    class Point {
      float x, y = 1; int hits;
      Point(float x) { this.x = x; }
      void move(float dx) { x += dx; hits++; }
      float sum() { return x + y; }
    }
    void setup() {
      Point p = new Point(2); Point q = p; q.move(3);
      println(p.sum() + " " + p.hits);
      Point[] many = new Point[3]; println(many[0] == null);
      many[1] = new Point(7); println(many[1].x);
    }`, lines("6.0 1", true, "7.0")],
  ["inheritance and virtual calls", `
    class Shape { String name; Shape(String n) { name = n; } float area() { return 0; }
      String show() { return name + " " + area(); } }
    class Square extends Shape { float side; Square(float s) { super("square"); side = s; }
      float area() { return side * side; } }
    class Loud extends Square { Loud() { super(3); } String show() { return super.show() + "!"; } }
    Shape[] all = new Shape[2]; all[0] = new Square(2); all[1] = new Loud();
    for (Shape s : all) println(s.show());`, lines("square 4.0", "square 9.0!")],
  ["linked structure and recursion over objects", `
    class Node { int v; Node next; Node(int v, Node n) { this.v = v; next = n; } }
    int total(Node n) { return n == null ? 0 : n.v + total(n.next); }
    void setup() { Node head = null; for (int i = 1; i <= 4; i++) head = new Node(i, head); println(total(head)); }`, lines(10)],
  ["PVector", `
    PVector a = new PVector(3, 4); println(a.mag()); a.add(new PVector(1, 1)); println(a.x + " " + a.y);
    PVector b = PVector.add(a, a); println(b.x); b.normalize(); println(abs(b.mag() - 1) < 0.001);
    PVector c = a.copy(); c.mult(2); println(c.x + " " + a.x); println(PVector.dist(a, c) > 0);`,
    lines("5.0", "4.0 5.0", "8.0", true, "8.0 4.0", true)],
  ["lists and maps", `
    ArrayList<String> list = new ArrayList<String>(); list.add("a"); list.add("b"); list.add(0, "z");
    println(list.size() + " " + list.get(0)); list.remove(0); for (String s : list) print(s); println();
    IntList nums = new IntList(); nums.append(5); nums.append(2); nums.sort(); println(nums.get(0) + nums.get(1));
    HashMap<String, Integer> ages = new HashMap<String, Integer>(); ages.put("bo", 3); ages.put("bo", ages.get("bo") + 1);
    println(ages.get("bo") + " " + ages.containsKey("al") + " " + ages.size());
    IntDict d = new IntDict(); d.set("k", 2); d.add("k", 5); println(d.get("k"));
    FloatList f = new FloatList(); f.append(1.5); println(f.max() + " " + f.size());
    ArrayList<int[]> boxes = new ArrayList(); boxes.add(new int[] {8}); println(boxes.get(0)[0]);`,
    lines("3 z", "ab", 7, "4 false 1", 7, "1.5 1", 8)],
  ["calls inside loops are not hoisted or merged", `
    int n = 0; int next() { n++; return n; }
    void setup() { int a = next() + next(); println(a); int g = n; next(); println(g + " " + n); }`, lines(3, "2 3")],
  ["optimizer respects globals changed by a call", `
    int g = 1; void change() { g = 50; }
    void setup() { g = 2; int a = g + 1; change(); int b = g + 1; println(a + " " + b); }`, lines("3 51")],
  ["array element reuse after a store", `
    int[] a = {1}; int x = a[0] * 2; a[0] = 5; int y = a[0] * 2; println(x + " " + y);`, lines("2 10")],
  ["evaluation order, left to right", `
    int g = 1; int bump() { g += 10; return g; }
    void setup() {
      int a = 1; int[] x = {a, a++, a}; println(x[0] + " " + x[1] + " " + x[2]);
      println(g + bump()); println(g); g += bump(); println(g);
      int i = 0; int[] y = new int[3]; y[i] = i++ + 5; println(y[0] + " " + i);
      y[i++] += 2; println(y[1] + " " + i);
      int[][] z = new int[a++][a]; println(z.length + " " + z[0].length);
      int s = 5; s = s++; println(s);
    }`, lines("1 1 2", 12, 11, 32, "5 1", "2 2", "2 3", 5)],
  ["static helpers, field initialisers and parent constructors", `
    class A { int x = 3; int[] more = {x, x + 1}; A() { x++; } static int twice(int v) { return v * 2; } }
    class B extends A { int y = x * 10; }
    class C extends B { C() { super(); y++; } }
    C c = new C(); println(c.x + " " + c.y + " " + c.more[1] + " " + A.twice(c.y));`, lines("4 41 4 82")],
  ["switch on strings inside a loop with continue", `
    String[] w = {"a", "b", "c"};
    for (String s : w) { switch (s) { case "a": continue; case "b": print("B"); break; default: print("?"); } print(";"); }`,
    "B;?;"],
  ["integer wrap and mixed number types", `
    byte b = 127; b++; println(b); char c = 'a'; c += 1; println(c); int i = (int) -2.9; println(i);
    double d = 0.1; println(d); float f = (float) d; println(f); println(7 / 2 * 2.0);`,
    lines(-128, "b", -2, "0.1", "0.1", "6.0")],
];

describe("language", () => {
  test.each(PROGRAMS)("%s", (_, source, expected) => {
    expect(run(source, false)).toBe(expected);
    expect(run(source, true)).toBe(expected);
  });
});

test("random is repeatable with a seed and stays in range", () => {
  const source = `randomSeed(7); float a = random(10); randomSeed(7); println(a == random(10)); println(a >= 0 && a < 10);
    noiseSeed(3); float n = noise(0.5, 0.2); println(n == noise(0.5, 0.2) && n >= 0 && n <= 1);`;
  expect(run(source, true)).toBe("true\ntrue\ntrue\n");
});

test.each([
  ["int[] a = new int[2];\nprintln(a[2]);", "out of range"],
  ["int[] a = new int[2];\na[-1] = 0;", "out of range"],
  ["String s;\nprintln(s.length());", "null"],
  ["class A { int x; }\nA a; println(a.x);", "null"],
  ["int n = -1;\nint[] a = new int[n];", "negative"],
  ["int f(int n) { return f(n + 1); }\nvoid setup() { f(0); }", "too deep"],
  ["int n = 2000000000;\nint[] a = new int[n];", "too large"],
  ["String s = \"ab\";\nprintln(s.charAt(5));", "out of range"],
  ["ArrayList<int> a = new ArrayList();\na.get(0);", "out of range"],
])("runtime error: %s", (source, message) => {
  for (const optimize of [false, true]) {
    expect(() => run(source, optimize)).toThrow(RuntimeError);
    expect(() => run(source, optimize)).toThrow(message);
  }
});

test.each([
  "int f() { }",
  "int f(boolean b) { if (b) return 1; }",
  "void f() { return 1; }",
  "int f() { return; }",
  "break;",
  "continue;",
  "final int x = 1; x = 2;",
  "int[] a = new int[2]; a = 1;",
  "int a; a[0] = 1;",
  "String s = 1;",
  "int x = 1.5 + 1;",
  "byte b = 5; char c = b;",
  "class A {} A a = new B();",
  "class A {} A a; a.x = 1;",
  "class A { void f() {} } A a; a.g();",
  "class A extends B {}",
  "class A extends B {} class B extends A {}",
  "class A {} class A {}",
  "class A { A(int x) {} } A a = new A();",
  "class A { A(int x) {} } class B extends A {}",
  "class A {} class B {} A a = new B();",
  "int f(int a) { return a; } void setup() { f(\"x\"); }",
  "void f(int a, int a) {}",
  "this.x = 1;",
  "switch (1.5) { case 1: break; }",
  "int a = 1; switch (a) { case a: break; }",
  "int a = 1; switch (a) { case 1: break; case 1: break; }",
  "boolean b = 1 < \"a\";",
  "for (int v : 5) {}",
  "ArrayList<Nope> x;",
  "1 + 2;",
  "int a = 1; a + 1 = 2;",
])("rejects: %s", (source) => {
  const result = compile(source, { optimize: false });
  expect(result.code).toBeUndefined();
  expect(result.diagnostics.items.length).toBeGreaterThan(0);
});

test("deeply nested input is an error, not a crash", () => {
  for (const source of ["int a = " + "(".repeat(20000) + "1;", "{".repeat(20000), "a" + ".b".repeat(20000) + ";"]) {
    expect(compile(source, { optimize: false }).diagnostics.hasErrors).toBe(true);
  }
});
