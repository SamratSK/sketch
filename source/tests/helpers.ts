import { expect } from "bun:test";
import { main } from "../cli.ts";
import { check } from "../compiler/semantic/checker.ts";
import { createEnv } from "../compiler/vm/env.ts";
import { Diagnostics } from "../compiler/shared/diagnostics.ts";
import { lex } from "../compiler/lexer/lexer.ts";
import { parse } from "../compiler/parser/parser.ts";
import { compile } from "../compiler/pipeline.ts";
import { generateTac } from "../compiler/tac/tacgen.ts";
import { Vm } from "../compiler/vm/vm.ts";
import { Painter } from "../runtime/painter.ts";
import { Recorder } from "../runtime/recorder.ts";

export function parseSource(source: string, diags = new Diagnostics()) {
  return parse(lex(source, diags), diags);
}

export function tac(source: string) {
  const diags = new Diagnostics();
  const checked = check(parseSource(source, diags), diags);
  if (diags.hasErrors) throw new Error(diags.render(source));
  return generateTac(checked);
}

/** Compiles and runs the top level and setup(), returning what was printed. */
export function run(source: string, optimize = false, stdin = ""): string {
  const result = compile(source, { optimize });
  expect(result.diagnostics.items).toEqual([]);
  let printed = "";
  const painter = new Painter(new Recorder());
  const vm = new Vm(result.code!, createEnv({ painter, out: (text) => void (printed += text), input: stdin.split("\n").filter((l) => l !== "") }));
  vm.run("<init>");
  vm.run("setup");
  return printed;
}

/** Runs the command line in this process and captures everything it writes. */
export function cli(args: string[], stdin = "") {
  const result = { code: 0, out: "", err: "" };
  result.code = main(args, {
    out: (text) => void (result.out += text),
    err: (text) => void (result.err += text),
    stdin: () => stdin,
  });
  return result;
}
