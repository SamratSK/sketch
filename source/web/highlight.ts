// Splits source text into coloured pieces, for code blocks and the editor.
// Unlike the lexer it keeps every character, including comments and spaces.
import { constants, variables } from "../compiler/builtins/index.ts";
import { KEYWORDS } from "../compiler/lexer/token.ts";

export type Kind = "comment" | "keyword" | "function" | "literal" | "system" | "plain";
export type Part = { text: string; kind: Kind };

// comment | string or character | colour or number | word, with a following "("
const PATTERN =
  /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|#[0-9A-Fa-f]{6}\b|\b\d+(?:\.\d+)?|\.\d+)|([A-Za-z_]\w*)(\s*\()?/g;

// A name right after one of these is being declared.
const TYPE_BEFORE = /(?:\b(?:boolean|byte|char|color|int|float|double|String|PImage|PVector)(?:\[\])*)\s+$/;

function wordKind(word: string, called: boolean, declared: boolean): Kind {
  if (word === "true" || word === "false") return "literal";
  if ((KEYWORDS as readonly string[]).includes(word)) return "keyword";
  if (called) return "function";
  return !declared && (constants.has(word) || variables.has(word)) ? "system" : "plain";
}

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
      const justBefore = source.slice(Math.max(0, match.index - 40), match.index); // not the whole file
      add(word, wordKind(word, !!paren, TYPE_BEFORE.test(justBefore)));
      add(paren ?? "", "plain");
    }
  }
  add(source.slice(done), "plain");
  return parts;
}

/** One line for the editor. `comment` says whether a block comment is open. */
export function tokenizeLine(line: string, comment: boolean): { tokens: { start: number; kind: Kind }[]; comment: boolean } {
  const opened = comment ? "/*" : "";
  const parts = highlight(opened + line);
  let at = -opened.length;
  const tokens = parts.flatMap((part) => {
    const start = Math.max(at, 0);
    at += part.text.length;
    return at > start ? [{ start, kind: part.kind }] : [];
  });
  const last = parts[parts.length - 1];
  const open = last?.kind === "comment" && last.text.startsWith("/*") && !(last.text.length >= 4 && last.text.endsWith("*/"));
  return { tokens, comment: open };
}
