// Runs every program in testcases/ and writes the table the report needs.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cli } from "./helpers.ts";

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : "");
const programs = (kind: string) => readdirSync(`testcases/${kind}`).filter((f) => f.endsWith(".sk"));
const report: string[] = [];

function record(file: string, expected: string, actual: string, passed: boolean): void {
  const block = (title: string, text: string) => `${title}:\n${text.replace(/^(?=.)/gm, "    ").trimEnd()}\n`;
  report.push(
    `=== ${file}: ${passed ? "PASS" : "FAIL"}\n` +
      block("input", read(file)) + block("expected output", expected) + block("actual output", actual),
  );
}

test.each(programs("valid"))("valid program: %s", (name) => {
  const file = `testcases/valid/${name}`;
  const expected = read(file.replace(/sk$/, "out"));
  for (const flags of [["--draw"], ["--draw", "-O0"]]) {
    const result = cli([file, ...flags], read(file.replace(/sk$/, "in")));
    const passed = result.code === 0 && result.out === expected;
    if (flags.length === 1) record(file, expected, result.out + result.err, passed);
    expect(result).toEqual({ code: 0, out: expected, err: "" });
  }
});

test.each(programs("invalid"))("invalid program: %s", (name) => {
  const file = `testcases/invalid/${name}`;
  const expected = read(file.replace(/sk$/, "err"));
  const result = cli([file]);
  record(file, expected, result.err, result.code !== 0 && result.err === expected);
  expect(result.code).not.toBe(0);
  expect(result.err).toBe(expected);
});

test("there are at least 5 valid and 3 invalid programs", () => {
  expect(programs("valid").length).toBeGreaterThanOrEqual(5);
  expect(programs("invalid").length).toBeGreaterThanOrEqual(3);
});

afterAll(() => {
  mkdirSync("outputs", { recursive: true });
  writeFileSync("outputs/test-report.txt", report.join("\n"));
});
