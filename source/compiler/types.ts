// Types are plain text: "int", "float[][]", "Ball", "ArrayList<Ball>", "HashMap<String,int>".

export type Type = string;

export const PRIMITIVES = ["boolean", "byte", "char", "color", "int", "float", "double"];

/** Wider numbers have a higher rank; a number converts to a higher rank on its own. */
const RANK: Record<string, number> = { byte: 1, char: 1, int: 2, float: 3, double: 4 };

export const isNumber = (t: Type) => t in RANK;
export const isInteger = (t: Type) => t === "int" || t === "byte" || t === "char";
export const isArray = (t: Type) => t.endsWith("[]");
export const elementOf = (t: Type) => t.slice(0, -2);
export const isReference = (t: Type) => !PRIMITIVES.includes(t) && t !== "void";
export const defaultValue = (t: Type) => (PRIMITIVES.includes(t) ? 0 : null);

/** The result of arithmetic on two numbers. */
export function promote(a: Type, b: Type): Type {
  if (a === "double" || b === "double") return "double";
  return a === "float" || b === "float" ? "float" : "int";
}

/** "HashMap<String,int>" gives { base: "HashMap", args: ["String", "int"] }. */
export function splitGeneric(t: Type): { base: string; args: Type[] } {
  const open = t.indexOf("<");
  if (open < 0 || !t.endsWith(">")) return { base: t, args: [] };
  const args: Type[] = [];
  let depth = 0;
  let current = "";
  for (const c of t.slice(open + 1, -1)) {
    if (c === "<") depth++;
    if (c === ">") depth--;
    if (c === "," && depth === 0) {
      args.push(current);
      current = "";
    } else current += c;
  }
  args.push(current);
  return { base: t.slice(0, open), args };
}

/**
 * How costly it is to use a `from` value where `to` is wanted: 0 means the same
 * type, Infinity means impossible. `distance` counts inheritance steps.
 */
export function conversionCost(to: Type, from: Type, distance: (sub: Type, base: Type) => number): number {
  if (to === from || to === "error" || from === "error") return 0;
  if (isNumber(to) && isNumber(from)) return RANK[to]! > RANK[from]! ? RANK[to]! - RANK[from]! : Infinity;
  if (from === "null") return isReference(to) ? 1 : Infinity;
  if (to === "PImage" && from === "PGraphics") return 1; // graphics can be used as an image
  // `new ArrayList()` without type arguments fits any ArrayList.
  if (splitGeneric(to).base === from && (from === "ArrayList" || from === "HashMap")) return 0;
  return distance(from, to);
}
