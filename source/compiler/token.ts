import type { Pos } from "./diagnostics.ts";

export const KEYWORDS = [
  "int", "float", "boolean", "color", "void", "if", "else", "while", "for", "true", "false",
] as const;

// Longest first, so "<=" is matched before "<".
export const SYMBOLS = [
  "==", "!=", "<=", ">=", "&&", "||",
  "+", "-", "*", "/", "%", "=", "<", ">", "!", "(", ")", "{", "}", ";", ",",
] as const;

export type TokenType =
  | (typeof KEYWORDS)[number]
  | (typeof SYMBOLS)[number]
  | "ident" | "intLit" | "floatLit" | "colorLit" | "eof";

export type Token = { type: TokenType; text: string; pos: Pos };
