import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cli } from "./helpers.ts";

const folder = mkdtempSync(join(tmpdir(), "sketch-"));
const file = (name: string, text: string) => {
  const path = join(folder, name);
  writeFileSync(path, text);
  return path;
};

test("a missing file or no file is a usage problem", () => {
  expect(cli(["no-such-file.sk"]).code).toBe(64);
  expect(cli([]).code).toBe(64);
});

test("an unknown flag is a usage problem", () => {
  expect(cli([file("a.sk", ""), "--toknes"]).code).toBe(64);
});

test("an empty file runs and does nothing", () => {
  expect(cli([file("empty.sk", "")])).toEqual({ code: 0, out: "", err: "" });
});

test("a compile error exits 1", () => {
  expect(cli([file("bad.sk", "x = 1;")]).code).toBe(1);
});

test("phase flags print each stage and --no-run stops there", () => {
  const result = cli([file("p.sk", "print(1 + 2);"), "--tokens", "--ast", "--symbols", "--tac", "--opt", "--asm", "--no-run"]);
  for (const title of ["tokens", "ast", "symbols", "tac", "optimized", "asm"]) expect(result.out).toContain(`== ${title} ==`);
  expect(result.out).toContain("param 3");
  expect(result.out.endsWith("3")).toBe(false);
});

test("stages reached before an error are still shown", () => {
  const result = cli([file("q.sk", "x = 1;"), "--tokens", "--tac"]);
  expect(result.code).toBe(1);
  expect(result.out).toContain("== tokens ==");
  expect(result.out).not.toContain("== tac ==");
});

test("--all writes every stage to outputs/", () => {
  expect(cli(["testcases/valid/declarations.sk", "--all", "--no-run"]).code).toBe(0);
  for (const name of ["tokens", "ast", "symbols", "tac", "optimized", "asm"]) {
    expect(readFileSync(`outputs/declarations/${name}.txt`, "utf8").length).toBeGreaterThan(0);
  }
});
