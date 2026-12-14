import type { Pos } from "../shared/diagnostics.ts";

export const TYPE_KEYWORDS = ["boolean", "byte", "char", "color", "int", "float", "double"] as const;

export const KEYWORDS = [
  ...TYPE_KEYWORDS,
  "void", "if", "else", "while", "for", "true", "false",
  "return", "break", "continue", "switch", "case", "default",
  "new", "class", "extends", "this", "super", "null", "final", "static",
] as const;

// Longest first, so "<=" is matched before "<".
export const SYMBOLS = [
  ">>>=", "<<=", ">>=", ">>>",
  "==", "!=", "<=", ">=", "&&", "||", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>",
  "+", "-", "*", "/", "%", "=", "<", ">", "!", "&", "|", "^", "~", "?", ":", ".",
  "(", ")", "{", "}", "[", "]", ";", ",",
] as const;

export type TokenType =
  | (typeof KEYWORDS)[number]
  | (typeof SYMBOLS)[number]
  | "ident" | "intLit" | "floatLit" | "colorLit" | "charLit" | "stringLit" | "eof";

/** For string and character literals, `text` is the value with escapes resolved. */
export type Token = { type: TokenType; text: string; pos: Pos };
