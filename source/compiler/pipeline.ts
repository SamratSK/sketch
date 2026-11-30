// Runs the compiler phases in order and keeps what each one produced.
import type { Program } from "./ast.ts";
import { type Checked, check } from "./checker.ts";
import type { CodeProgram } from "./code.ts";
import { generateCode } from "./codegen.ts";
import { Diagnostics } from "./diagnostics.ts";
import { lex } from "./lexer.ts";
import { optimize } from "./optimizer.ts";
import { parse } from "./parser.ts";
import type { TacProgram } from "./tac.ts";
import { generateTac } from "./tacgen.ts";
import type { Token } from "./token.ts";

export type Compilation = {
  tokens: Token[];
  ast: Program;
  checked?: Checked;
  tac?: TacProgram;
  optimized?: TacProgram;
  code?: CodeProgram; // only present when there are no errors
  diagnostics: Diagnostics;
};

export function compile(source: string, options: { optimize: boolean }): Compilation {
  const diagnostics = new Diagnostics();
  const tokens = lex(source, diagnostics);
  const ast = parse(tokens, diagnostics);
  const result: Compilation = { tokens, ast, diagnostics };
  if (diagnostics.hasErrors) return result;

  result.checked = check(ast, diagnostics);
  if (diagnostics.hasErrors) return result;

  result.tac = generateTac(result.checked);
  result.optimized = options.optimize ? optimize(result.tac) : result.tac;
  result.code = generateCode(result.optimized);
  return result;
}
