import { Diagnostics } from "../compiler/diagnostics.ts";
import { lex } from "../compiler/lexer.ts";
import { parse } from "../compiler/parser.ts";

export function parseSource(source: string, diags = new Diagnostics()) {
  return parse(lex(source, diags), diags);
}
