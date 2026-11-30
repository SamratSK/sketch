import { check } from "../compiler/checker.ts";
import { Diagnostics } from "../compiler/diagnostics.ts";
import { lex } from "../compiler/lexer.ts";
import { parse } from "../compiler/parser.ts";
import { generateTac } from "../compiler/tacgen.ts";

export function parseSource(source: string, diags = new Diagnostics()) {
  return parse(lex(source, diags), diags);
}

export function tac(source: string) {
  const diags = new Diagnostics();
  const checked = check(parseSource(source, diags), diags);
  if (diags.hasErrors) throw new Error(diags.render(source));
  return generateTac(checked);
}
