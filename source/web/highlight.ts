// Splits source text into coloured pieces for the editor. Unlike the lexer it
// keeps every character, including comments and spaces.
import { KEYWORDS } from "../compiler/token.ts";

export type Kind = "comment" | "keyword" | "function" | "literal" | "plain";
export type Part = { text: string; kind: Kind };

const PATTERN =
  /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(#[0-9A-Fa-f]{6}\b|\b\d+(?:\.\d+)?|\.\d+)|([A-Za-z_]\w*)(\s*\()?/g;

export function highlight(source: string): Part[] {
  const parts: Part[] = [];
  let done = 0;
  const add = (text: string, kind: Kind) => text && parts.push({ text, kind });

  for (const match of source.matchAll(PATTERN)) {
    const [whole, comment, literal, word, paren] = match;
    add(source.slice(done, match.index), "plain");
    done = match.index + whole.length;
    if (comment) add(comment, "comment");
    else if (literal) add(literal, "literal");
    else if (word) {
      const keyword = (KEYWORDS as readonly string[]).includes(word);
      add(word, word === "true" || word === "false" ? "literal" : keyword ? "keyword" : paren ? "function" : "plain");
      add(paren ?? "", "plain");
    }
  }
  add(source.slice(done), "plain");
  return parts;
}
