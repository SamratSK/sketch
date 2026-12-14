// A printable view of what each phase produced, for the web page and the CLI.
import { printAst } from "./parser/ast-printer.ts";
import { printCode } from "./codegen/code.ts";
import type { Compilation } from "./pipeline.ts";
import { printTac, type TacProgram } from "./tac/tac.ts";
import type { Token } from "./lexer/token.ts";

export type Phase = "tokens" | "ast" | "symbols" | "tac" | "optimized" | "asm";

const LIMIT = 200_000; // characters; keeps the page quick for very long programs

function tokenTable(tokens: Token[]): string {
  const rows = tokens.map((t) => `${`${t.pos.line}:${t.pos.col}`.padEnd(9)}${t.type.padEnd(10)}${t.text}`.trimEnd());
  return `line:col type      text\n${rows.join("\n")}\n`;
}

function program(tac: TacProgram): string {
  const own = tac.functions.filter((f) => !f.library);
  const count = own.reduce((n, f) => n + f.code.length, 0);
  const body = own.map((f) => `${f.name}:\n${printTac(f).replace(/^(?=.)/gm, "  ")}`).join("\n");
  return `${count} instructions\n\n${body}`;
}

const clip = (text: string) => (text.length > LIMIT ? text.slice(0, LIMIT) + "\n... (shortened)\n" : text);

/** Stages that were not reached are empty strings. */
export function dumps(c: Compilation): Record<Phase, string> {
  return {
    tokens: clip(tokenTable(c.tokens)),
    ast: clip(printAst(c.ast)),
    symbols: c.checked ? clip(c.checked.symbols.table()) : "",
    tac: c.tac ? clip(program(c.tac)) : "",
    optimized: c.optimized ? clip(program(c.optimized)) : "",
    asm: c.code ? clip(printCode(c.code)) : "",
  };
}
