// The web page's logic that needs no browser: routes, serving, highlighting,
// the data behind the compiler views and the reference.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { respond } from "../../scripts/serve.ts";
import { compile } from "../compiler/pipeline.ts";
import { highlight, tokenizeLine } from "../web/highlight.ts";
import { astTree, diffLines, instructionWords, tokenKind, tokenLength, usesOf } from "../web/phases.ts";
import { referenceSections } from "../web/reference-data.ts";
import { matchRoute, routePath } from "../web/router.ts";

test("paths choose pages", () => {
  expect(matchRoute("")).toEqual({ page: "home" });
  expect(matchRoute("playground")).toEqual({ page: "playground" });
  expect(matchRoute("playground/")).toEqual({ page: "playground" });
  expect(matchRoute("compiler")).toEqual({ page: "compiler", stage: "tokens" });
  expect(matchRoute("compiler/ast")).toEqual({ page: "compiler", stage: "ast" });
  expect(matchRoute("reference")).toEqual({ page: "reference", section: "language" });
  expect(matchRoute("reference/shapes")).toEqual({ page: "reference", section: "shapes" });
  for (const bad of ["nothing", "compiler/nothing", "reference/nothing", "playground/more"]) {
    expect(matchRoute(bad)).toEqual({ page: "missing" });
  }
});

test("a path is read relative to the site's base", () => {
  expect(routePath("/compiler/ast", "/")).toBe("compiler/ast");
  expect(routePath("/sketch/compiler/ast", "/sketch/")).toBe("compiler/ast");
  expect(routePath("/sketch/", "/sketch/")).toBe("");
});

test("the server gives the page for every route, but not for missing files", async () => {
  const root = mkdtempSync(join(tmpdir(), "sketch-"));
  writeFileSync(join(root, "index.html"), "<p>page</p>");
  writeFileSync(join(root, "main.js"), "1");
  const get = async (path: string) => {
    const response = await respond(root, new Request("http://localhost" + path));
    return [response.status, await response.text()];
  };
  expect(await get("/")).toEqual([200, "<p>page</p>"]);
  expect(await get("/compiler/ast")).toEqual([200, "<p>page</p>"]);
  expect(await get("/main.js")).toEqual([200, "1"]);
  expect((await get("/gone.js"))[0]).toBe(404);
  expect((await get("/%2e%2e%2fsecret.txt"))[0]).toBe(404);
  expect((await get("/%"))[0]).toBe(400);
});

test("highlighting marks strings and system names, never inside strings", () => {
  const parts = highlight('text("for width", width, PI); // width');
  const kinds = parts.filter((p) => p.kind !== "plain").map((p) => [p.text, p.kind]);
  expect(kinds).toEqual([
    ["text", "function"], ['"for width"', "literal"], ["width", "system"], ["PI", "system"], ["// width", "comment"],
  ]);
});

test("a declared name is not coloured as a system value", () => {
  const system = (code: string) => highlight(code).filter((p) => p.kind === "system").map((p) => p.text);
  expect(system("rect(float width, color[] pixels, PImage key)")).toEqual([]);
  expect(system("float w = width; return height;")).toEqual(["width", "height"]);
});

test("lines can be coloured one at a time inside a block comment", () => {
  const first = tokenizeLine("int a; /* start", false);
  expect(first.comment).toBe(true);
  const middle = tokenizeLine("int b", true);
  expect(middle).toEqual({ tokens: [{ start: 0, kind: "comment" }], comment: true });
  const last = tokenizeLine("end */ int c", true);
  expect(last.comment).toBe(false);
  expect(last.tokens.find((t) => t.kind === "keyword")).toEqual({ start: 7, kind: "keyword" });
  expect(tokenizeLine("/ still", true).comment).toBe(true);
  expect(tokenizeLine("x /*/", false).comment).toBe(true);
  expect(tokenizeLine("/**/ x", false).comment).toBe(false);
});

test("tokens have a kind and a length in the source", () => {
  const tokens = compile('int a = 2; print("hi");', { optimize: false }).tokens;
  expect(tokens.slice(0, 5).map(tokenKind)).toEqual(["keyword", "name", "symbol", "literal", "symbol"]);
  expect(tokenLength(tokens.find((t) => t.type === "stringLit")!)).toBe(4);
});

test("the syntax tree nests nodes and keeps their positions", () => {
  const tree = astTree(compile("int a = 1;\nif (a > 0) {\n  print(a);\n}", { optimize: false }).ast);
  expect(tree.label).toBe("Program");
  expect(tree.children.map((c) => [c.label, c.pos?.line])).toEqual([["VarDecl int a", 1], ["If", 2]]);
  const branches = tree.children[1]!.children;
  expect(branches.map((c) => [c.label, c.pos?.line])).toEqual([["Condition", 2], ["Then", 2]]);
});

test("a diff marks what the optimizer removed and added", () => {
  expect(diffLines(["a", "b", "c"], ["a", "d", "c"])).toEqual({
    before: ["same", "removed", "same"],
    after: ["same", "added", "same"],
  });
  expect(diffLines([], ["a"])).toEqual({ before: [], after: ["added"] });
});

test("an instruction splits into words that can be followed", () => {
  expect(instructionWords('t1 = call text, 2')).toEqual([
    { text: "t1", kind: "temp" }, { text: " = ", kind: "other" }, { text: "call", kind: "word" },
    { text: " ", kind: "other" }, { text: "text", kind: "name" }, { text: ", ", kind: "other" },
    { text: "2", kind: "constant" },
  ]);
  expect(instructionWords('ifFalse x goto L2')[4]).toEqual({ text: "goto", kind: "word" });
  expect(instructionWords('ifFalse x goto L2').at(-1)).toEqual({ text: "L2", kind: "label" });
  expect(instructionWords('s = "t1 goto"').at(-1)).toEqual({ text: '"t1 goto"', kind: "constant" });
  // Conversions are operations, not names to follow.
  for (const op of ["i2f", "d2i", "f2s"]) {
    expect(instructionWords(`t1 = ${op} x`)[2]).toEqual({ text: op, kind: "word" });
  }
});

test("a symbol knows where it is used", () => {
  const c = compile("int a = 1;\na = a + 2;", { optimize: false });
  const a = c.checked!.symbols.all.find((s) => s.name === "a")!;
  expect(usesOf(c.checked!, a).map((p) => [p.line, p.col])).toEqual([[2, 1], [2, 5]]);
});

test("two scopes with the same name are told apart", () => {
  const c = compile("void setup() { for (int i = 0; i < 1; i++) { int a; } for (int j = 0; j < 1; j++) {} }", { optimize: false });
  const own = c.checked!.symbols.all.filter((s) => !s.library);
  const [i, j] = ["i", "j"].map((name) => own.find((s) => s.name === name)!);
  expect(i!.path).toStartWith("setup > ");
  expect(i!.scopeId).not.toBe(j!.scopeId);
});

test("the reference lists every built-in once, in named sections", () => {
  const sections = referenceSections();
  const ids = sections.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).not.toContain("language");
  const names = sections.flatMap((s) => s.entries.map((e) => e.name));
  for (const name of ["circle", "fill", "noise", "mouseX", "PI", "String.charAt", "PVector.add", "setup", "mousePressed"]) {
    expect(names).toContain(name);
  }
  expect(names.filter((n) => n === "circle").length).toBe(1);
  const fill = sections.flatMap((s) => s.entries).find((e) => e.name === "fill")!;
  expect(fill.signatures.some((s) => /^fill\(color \w+\)$/.test(s))).toBe(true);
  const add = sections.flatMap((s) => s.entries).find((e) => e.name === "PVector.add")!;
  expect(add.signatures).toContain("PVector .add(float dx, float dy) → PVector");
  expect(sections.every((s) => s.entries.length > 0 && s.title)).toBe(true);
});
