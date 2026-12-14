// Phase 1: turns source text into tokens.
import type { Diagnostics, Pos } from "../shared/diagnostics.ts";
import { KEYWORDS, SYMBOLS, type Token, type TokenType } from "./token.ts";

const MAX_INT = 2147483647;
const ESCAPES: Record<string, string> = {
  n: "\n", t: "\t", r: "\r", "0": String.fromCharCode(0), '"': '"', "'": "'", "\\": "\\",
};
const isDigit = (c: string) => c >= "0" && c <= "9";
const isNameStart = (c: string) => /^[A-Za-z_]$/.test(c);
const isNamePart = (c: string) => /^[A-Za-z0-9_]$/.test(c);
const isLineEnd = (c: string) => c === "\n" || c === "\r";

export function lex(source: string, diags: Diagnostics): Token[] {
  const text = source.replace(/^\uFEFF/, "");
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const peek = (offset = 0) => text[i + offset] ?? "";
  const advance = () => {
    const c = text[i++]!;
    if (c === "\n" || (c === "\r" && peek() !== "\n")) {
      line++;
      col = 1;
    } else if (c !== "\r") {
      col++;
    }
    return c;
  };
  const takeWhile = (test: (c: string) => boolean) => {
    let out = "";
    while (i < text.length && test(peek())) out += advance();
    return out;
  };
  const push = (type: TokenType, value: string, pos: Pos) => tokens.push({ type, text: value, pos });
  const fail = (pos: Pos, message: string) => diags.add("lexical", pos, message);

  while (i < text.length) {
    const c = peek();
    const pos = { line, col };

    if (/\s/.test(c)) {
      advance();
    } else if (c === "/" && peek(1) === "/") {
      takeWhile((x) => !isLineEnd(x));
    } else if (c === "/" && peek(1) === "*") {
      advance();
      advance();
      while (i < text.length && !(peek() === "*" && peek(1) === "/")) advance();
      if (i >= text.length) fail(pos, "unterminated comment");
      else {
        advance();
        advance();
      }
    } else if (isNameStart(c)) {
      const word = takeWhile(isNamePart);
      const keyword = (KEYWORDS as readonly string[]).includes(word);
      push(keyword ? (word as TokenType) : "ident", word, pos);
    } else if (isDigit(c) || (c === "." && isDigit(peek(1)))) {
      number(pos);
    } else if (c === '"' || c === "'") {
      quoted(pos);
    } else if (c === "#") {
      advance();
      const hex = takeWhile(isNamePart);
      if (/^[0-9A-Fa-f]{6}$/.test(hex)) push("colorLit", "#" + hex, pos);
      else fail(pos, `a colour needs exactly 6 hex digits, found '#${hex}'`);
    } else {
      const symbol = SYMBOLS.find((s) => text.startsWith(s, i));
      if (symbol) {
        for (let k = 0; k < symbol.length; k++) advance();
        push(symbol, symbol, pos);
      } else {
        const bad = String.fromCodePoint(text.codePointAt(i)!);
        for (let k = 0; k < bad.length; k++) advance();
        fail(pos, `unknown character '${bad}'`);
      }
    }
  }
  push("eof", "", { line, col });
  return tokens;

  /** A "string" or a 'c' character, with backslash escapes. */
  function quoted(pos: Pos): void {
    const quote = advance();
    let value = "";
    while (i < text.length && peek() !== quote && !isLineEnd(peek())) {
      let c = advance();
      if (c === "\\") {
        const code = i >= text.length || isLineEnd(peek()) ? "" : advance();
        const escaped = ESCAPES[code];
        if (escaped === undefined) fail(pos, `unknown escape '\\${code}'`);
        c = escaped ?? "";
      }
      value += c;
    }
    if (peek() !== quote) return fail(pos, quote === '"' ? "unterminated string" : "unterminated character");
    advance();
    if (quote === '"') return void push("stringLit", value, pos);
    if (value.length !== 1) return fail(pos, "a character literal holds exactly one character");
    push("charLit", value, pos);
  }

  function number(pos: Pos): void {
    let value = takeWhile(isDigit);
    let isFloat = false;
    if (peek() === ".") {
      isFloat = true;
      value += advance();
      const fraction = takeWhile(isDigit);
      value += fraction;
      if (!fraction) {
        value += takeWhile(isNamePart);
        return fail(pos, `a number needs a digit after the point: '${value}'`);
      }
    }
    if (isNameStart(peek()) || peek() === ".") {
      value += takeWhile((x) => isNamePart(x) || x === ".");
      return fail(pos, `malformed number '${value}'`);
    }
    if (!isFloat && Number(value) > MAX_INT) return fail(pos, `integer '${value}' is too large`);
    if (isFloat && !Number.isFinite(Math.fround(Number(value)))) return fail(pos, `number '${value}' is too large`);
    push(isFloat ? "floatLit" : "intLit", value, pos);
  }
}
