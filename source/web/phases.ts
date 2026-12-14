// Turns what the compiler produced into data the stage views can draw.
import { astLines } from "../compiler/parser/ast-printer.ts";
import type { Program } from "../compiler/parser/ast.ts";
import type { Checked } from "../compiler/semantic/checker.ts";
import type { Pos } from "../compiler/shared/diagnostics.ts";
import type { Sym } from "../compiler/semantic/symbols.ts";
import { KEYWORDS, SYMBOLS, type Token } from "../compiler/lexer/token.ts";

export type TokenKind = "keyword" | "name" | "literal" | "symbol";

export function tokenKind(token: Token): TokenKind {
  const type = token.type as string;
  if (type === "ident") return "name";
  if (type === "true" || type === "false" || type === "null" || type.endsWith("Lit")) return "literal";
  if ((KEYWORDS as readonly string[]).includes(type)) return "keyword";
  return (SYMBOLS as readonly string[]).includes(type) ? "symbol" : "name";
}

/** How many characters of the source the token covers (escapes are estimated). */
export function tokenLength(token: Token): number {
  return token.type === "stringLit" || token.type === "charLit" ? JSON.stringify(token.text).length : token.text.length;
}

export type TreeNode = { label: string; pos?: Pos; children: TreeNode[] };

export function astTree(program: Program): TreeNode {
  const [first, ...rest] = astLines(program);
  const root: TreeNode = { label: first!.text, children: [] };
  const path = [root]; // path[d] is the latest node at depth d
  for (const line of rest) {
    const node: TreeNode = { label: line.text, pos: line.pos, children: [] };
    path[line.depth - 1]!.children.push(node);
    path[line.depth] = node;
  }
  return root;
}

export type Mark = "same" | "removed" | "added";

/** Line-by-line differences, from the longest common subsequence. */
export function diffLines(before: string[], after: string[]): { before: Mark[]; after: Mark[] } {
  const result = {
    before: before.map((): Mark => "removed"),
    after: after.map((): Mark => "added"),
  };
  const width = after.length + 1;
  // ponytail: quadratic memory; a function beyond a few thousand lines gets no marks.
  if (width * (before.length + 1) > 4_000_000) {
    return { before: before.map(() => "same"), after: after.map(() => "same") };
  }
  const common = new Uint32Array(width * (before.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      common[i * width + j] = before[i] === after[j]
        ? common[(i + 1) * width + j + 1]! + 1
        : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
    }
  }
  for (let i = 0, j = 0; i < before.length && j < after.length; ) {
    if (before[i] === after[j]) {
      result.before[i++] = "same";
      result.after[j++] = "same";
    } else if (common[(i + 1) * width + j]! >= common[i * width + j + 1]!) i++;
    else j++;
  }
  return result;
}

export type Word = { text: string; kind: "temp" | "label" | "constant" | "word" | "name" | "other" };

const OPERATIONS = ["goto", "ifFalse", "call", "param", "ret", "invoke", "virtual", "new"];
const WORD = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?(?:E-?\d+)?\b)|([A-Za-z_]\w*)/g;

/** Splits a printed TAC instruction so that each name can be followed. */
export function instructionWords(text: string): Word[] {
  const words: Word[] = [];
  let done = 0;
  const add = (text: string, kind: Word["kind"]) => text && words.push({ text, kind });
  for (const match of text.matchAll(WORD)) {
    const [whole, constant, name] = match;
    add(text.slice(done, match.index), "other");
    done = match.index + whole.length;
    if (constant) add(constant, "constant");
    else if (OPERATIONS.includes(name!) || /^[ifdbckr]2[ifdbcs]$/.test(name!)) add(name!, "word");
    else if (["true", "false", "null"].includes(name!)) add(name!, "constant");
    // ponytail: a program variable called t1 or L1 is coloured like a temporary or label.
    else add(name!, /^t\d+$/.test(name!) ? "temp" : /^L\d+$/.test(name!) ? "label" : "name");
  }
  add(text.slice(done), "other");
  return words;
}

/** Where a variable is read or written, in source order. */
export function usesOf(checked: Checked, symbol: Sym): Pos[] {
  const found: Pos[] = [];
  for (const [node, ref] of checked.refs) {
    if (ref.kind === "var" && ref.sym === symbol && node.kind !== "varDecl") found.push(node.pos);
  }
  return found.sort((a, b) => a.line - b.line || a.col - b.col);
}
