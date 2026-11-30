// The order a sketch runs in: top level, then setup() once, then draw() per frame.
import type { CodeProgram } from "../compiler/code.ts";
import type { Env } from "../compiler/env.ts";
import { Vm } from "../compiler/vm.ts";

export function start(code: CodeProgram, env: Env): { frame: (() => void) | undefined } {
  const vm = new Vm(code, env);
  vm.run("<init>");
  vm.run("setup");
  return { frame: vm.has("draw") ? () => vm.run("draw") : undefined };
}
