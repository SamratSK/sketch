import { expect, test } from "bun:test";
import { dumps } from "../compiler/dump.ts";
import { compile } from "../compiler/pipeline.ts";
import { ConsoleBuffer } from "../web/console-buffer.ts";
import { highlight } from "../web/highlight.ts";

test("every phase has a dump", () => {
  const phases = dumps(compile("int a = 1; print(a);", { optimize: true }));
  for (const [name, text] of Object.entries(phases)) expect([name, text.length > 0]).toEqual([name, true]);
  expect(phases.tokens).toContain("intLit");
  expect(phases.optimized).not.toBe(phases.tac);
});

test("stages that were not reached are empty", () => {
  const phases = dumps(compile("int = ;", { optimize: true }));
  expect(phases.tokens.length).toBeGreaterThan(0);
  expect([phases.symbols, phases.tac, phases.optimized, phases.asm]).toEqual(["", "", "", ""]);
});

test("console output is sent in batches", () => {
  const sent: string[] = [];
  const buffer = new ConsoleBuffer((text) => sent.push(text), 4);
  buffer.write("ab");
  expect(sent).toEqual([]);
  buffer.write("cd");
  expect(sent).toEqual(["abcd"]);
  buffer.write("e");
  buffer.flush();
  expect(sent).toEqual(["abcd", "e"]);
});

test("endless printing is rate limited and keeps only the newest text", () => {
  const sent: string[] = [];
  let time = 0;
  const buffer = new ConsoleBuffer((text) => sent.push(text), 4, { interval: 50, keep: 10, now: () => time });
  for (let i = 0; i < 1000; i++) buffer.write("abcd");
  expect(sent.length).toBe(1);
  time = 60;
  buffer.write("last");
  expect(sent.length).toBe(2);
  expect(sent[1]!.length).toBe(10);
  expect(sent[1]!.endsWith("last")).toBe(true);
});

test("highlighting keeps every character and marks the kinds", () => {
  const source = "// hi\nint x = 10; /* c */ circle(x, #FF0000, 2.5);\n/* open";
  const parts = highlight(source);
  expect(parts.map((p) => p.text).join("")).toBe(source);
  const kinds = (text: string) => parts.find((p) => p.text === text)?.kind;
  expect([kinds("// hi"), kinds("int"), kinds("circle"), kinds("10"), kinds("#FF0000"), kinds("/* open")]).toEqual([
    "comment", "keyword", "function", "literal", "literal", "comment",
  ]);
});
