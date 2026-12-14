// Runs the compiler phases in order and keeps what each one produced.
import { checkAssigned } from "./semantic/assigned.ts";
import type { Program } from "./parser/ast.ts";
import { type Checked, check } from "./semantic/checker.ts";
import type { CodeProgram } from "./codegen/code.ts";
import { generateCode } from "./codegen/codegen.ts";
import { Diagnostics } from "./shared/diagnostics.ts";
import { lex } from "./lexer/lexer.ts";
import { LIBRARY } from "./builtins/library.ts";
import { optimize } from "./optimizer/optimizer.ts";
import { parse } from "./parser/parser.ts";
import type { TacProgram } from "./tac/tac.ts";
import { generateTac } from "./tac/tacgen.ts";
import type { Token } from "./lexer/token.ts";

export type Compilation = {
  tokens: Token[];
  ast: Program;
  checked?: Checked;
  tac?: TacProgram;
  optimized?: TacProgram;
  code?: CodeProgram; // only present when there are no errors
  diagnostics: Diagnostics;
};

/** Adds the library classes the program uses and does not declare itself. */
function addLibrary(program: Program, tokens: Token[]): void {
  for (const [name, source] of Object.entries(LIBRARY)) {
    const used = tokens.some((t) => t.type === "ident" && t.text === name);
    if (!used || program.classes.some((c) => c.name === name)) continue;
    const diagnostics = new Diagnostics();
    const library = parse(lex(source, diagnostics), diagnostics);
    program.classes.push(...library.classes.map((c) => ({ ...c, library: true })));
  }
}

export function compile(source: string, options: { optimize: boolean }): Compilation {
  const diagnostics = new Diagnostics();
  const tokens = lex(source, diagnostics);
  const ast = parse(tokens, diagnostics);
  const result: Compilation = { tokens, ast, diagnostics };
  if (diagnostics.hasErrors) return result;

  addLibrary(ast, tokens);
  result.checked = check(ast, diagnostics);
  // Flow analysis needs every name resolved, so it runs on correct programs only.
  if (!diagnostics.hasErrors) checkAssigned(result.checked, diagnostics);
  if (diagnostics.hasErrors) return result;

  result.tac = generateTac(result.checked);
  result.optimized = options.optimize ? optimize(result.tac) : result.tac;
  result.code = generateCode(result.optimized);
  return result;
}
