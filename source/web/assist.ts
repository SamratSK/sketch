// IntelliSense: completions, hover, parameter help and go to definition.
//
// A program being typed seldom parses, so this reads the tokens (the lexer
// always succeeds) and looks for declarations, instead of using the parser.
import { classTable } from "../compiler/semantic/classes.ts";
import { Diagnostics } from "../compiler/shared/diagnostics.ts";
import { lex } from "../compiler/lexer/lexer.ts";
import { LIBRARY } from "../compiler/builtins/library.ts";
import { KEYWORDS, type Token, TYPE_KEYWORDS } from "../compiler/lexer/token.ts";
import { splitGeneric } from "../compiler/shared/types.ts";
import { highlight } from "./highlight.ts";
import { type Entry, referenceSections } from "./reference-data.ts";

type Param = { type: string; name: string };

export type Declaration = {
  name: string;
  kind: "variable" | "parameter" | "field" | "function" | "method" | "class";
  type: string; // of the value, or what a function returns
  line: number;
  col: number;
  params?: Param[];
  owner?: string; // the class of a field or method
  superName?: string;
  isStatic?: boolean;
  /** The tokens between which a variable or parameter can be used. */
  from: number;
  to: number;
};

export type Suggestion = {
  label: string;
  kind: "keyword" | "type" | "variable" | "field" | "function" | "method" | "class" | "constant" | "snippet";
  insert: string; // may hold snippet placeholders such as ${1:x}
  detail?: string;
  doc?: string;
};

// ---------- reading declarations ----------

const TYPE_STARTS = new Set<string>([...TYPE_KEYWORDS, "void", "ident"]);
const BEFORE_DECLARATION = new Set<string>([";", "{", "}", "(", ",", ")", "final", "static"]);
const OPENERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

const read = (source: string) => lex(source, new Diagnostics()).slice(0, -1);

/** For each bracket, the index of its partner. Unclosed ones end with the file. */
function partners(tokens: Token[]): number[] {
  const partner: number[] = Array(tokens.length).fill(tokens.length);
  const open: number[] = [];
  tokens.forEach((t, i) => {
    if (OPENERS[t.type]) open.push(i);
    else if (t.type === ")" || t.type === "]" || t.type === "}") {
      const last = open.findLastIndex((o) => OPENERS[tokens[o]!.type] === t.type);
      if (last < 0) return;
      const [start] = open.splice(last);
      partner[start!] = i;
      partner[i] = start!;
    }
  });
  return partner;
}

/** A written type starting at `i`, such as `int[]` or `HashMap<String, int>`. */
function typeAt(tokens: Token[], i: number): { type: string; next: number } | undefined {
  if (!TYPE_STARTS.has(tokens[i]?.type ?? "")) return undefined;
  let type = tokens[i]!.text;
  let next = i + 1;
  if (tokens[next]?.type === "<") {
    let depth = 0;
    do {
      const t = tokens[next];
      if (!t || !["<", ">", ">>", ">>>", ",", "ident", "[", "]", ...TYPE_KEYWORDS].includes(t.type)) return undefined;
      depth += t.type === "<" ? 1 : t.type.startsWith(">") ? -t.type.length : 0;
      type += t.text;
      next++;
    } while (depth > 0);
  }
  while (tokens[next]?.type === "[" && tokens[next + 1]?.type === "]") {
    type += "[]";
    next += 2;
  }
  return { type, next };
}

function scan(tokens: Token[]): Declaration[] {
  const partner = partners(tokens);
  const found: Declaration[] = [];
  const braces: { end: number; className?: string }[] = [];
  const parens: number[] = [];
  let pendingClass: string | undefined;

  const declare = (token: Token, rest: Omit<Declaration, "name" | "line" | "col">) =>
    found.push({ name: token.text, line: token.pos.line, col: token.pos.col, ...rest });

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    while (braces.length && i > braces[braces.length - 1]!.end) braces.pop();
    if (t.type === "{") {
      braces.push({ end: partner[i]!, className: pendingClass });
      pendingClass = undefined;
      continue;
    }
    if (t.type === "(") parens.push(i);
    if (t.type === ")") parens.pop();
    if (t.type === "class" && tokens[i + 1]?.type === "ident") {
      const parent = tokens[i + 2]?.type === "extends" ? tokens[i + 3]?.text : undefined;
      pendingClass = tokens[i + 1]!.text;
      declare(tokens[i + 1]!, { kind: "class", type: pendingClass, superName: parent, from: 0, to: tokens.length });
      i++;
      continue;
    }

    const before = tokens[i - 1];
    if (before && !BEFORE_DECLARATION.has(before.type) && !["public", "private", "protected"].includes(before.text)) continue;
    const written = typeAt(tokens, i);
    const name = written && tokens[written.next];
    if (!written || name?.type !== "ident") continue;
    const after = tokens[written.next + 1]?.type;
    const scope = braces[braces.length - 1];
    const member = scope?.className;
    const isStatic = before?.type === "static";

    if (after === "(" && parens.length === 0) {
      const end = partner[written.next + 1]!;
      const params: Param[] = [];
      for (let p = written.next + 2; p < end; p++) {
        const param = typeAt(tokens, p);
        if (param && tokens[param.next]?.type === "ident") {
          params.push({ type: param.type, name: tokens[param.next]!.text });
          p = param.next;
        }
      }
      declare(name, {
        kind: member ? "method" : "function", type: written.type, params, owner: member, isStatic, from: 0, to: tokens.length,
      });
      i = written.next; // the parameters are read next, as variables
      continue;
    }
    if (after !== undefined && !["=", ";", ",", ")", ":"].includes(after)) continue;

    // Where it can be used: a parameter or loop variable lives in the body that follows.
    let from = written.next;
    let to = scope?.end ?? tokens.length;
    let kind: Declaration["kind"] = member ? "field" : "variable";
    const paren = parens[parens.length - 1];
    if (paren !== undefined) {
      const body = partner[paren]! + 1;
      to = tokens[body]?.type === "{" ? partner[body]! : to;
      kind = tokens[paren - 1]?.type === "ident" ? "parameter" : "variable";
    } else if (!scope) {
      from = 0; // functions may use a global declared further down
    }
    const common = { kind, type: written.type, owner: kind === "field" ? member : undefined, isStatic, from, to };
    declare(name, common);

    // Further names in the same statement: int a = 1, b, c;
    if (paren === undefined) {
      for (let j = written.next + 1; j < tokens.length && tokens[j]!.type !== ";"; j++) {
        if (OPENERS[tokens[j]!.type]) j = partner[j]!;
        else if (tokens[j]!.type === "}") break;
        else if (tokens[j]!.type === "," && tokens[j + 1]?.type === "ident" && ["=", ",", ";"].includes(tokens[j + 2]?.type ?? "")) {
          declare(tokens[j + 1]!, { ...common, from: from === 0 ? 0 : j + 1 });
        }
      }
    }
    i = written.next;
  }
  return found;
}

// The classes that come with the language are read the same way as the program's.
const libraryDeclarations = Object.values(LIBRARY).flatMap((source) => scan(read(source)));

// ---------- what the cursor can see ----------

type Context = {
  tokens: Token[]; // the whole program
  before: Token[]; // those that end at or before the cursor
  declarations: Declaration[]; // the program's, then the library's
  visible: Declaration[];
  className?: string; // the class the cursor is inside
};

function context(source: string, line: number, col: number): Context {
  const tokens = read(source);
  const cursor = tokens.filter((t) => t.pos.line < line || (t.pos.line === line && t.pos.col < col)).length;
  const own = scan(tokens);
  const classes = new Set(own.filter((d) => d.kind === "class").map((d) => d.name));
  const declarations = [...own, ...libraryDeclarations.filter((d) => !classes.has(d.owner ?? d.name))];

  const partner = partners(tokens);
  let className: string | undefined;
  for (let i = 0; i < cursor; i++) {
    if (tokens[i]!.type !== "class") continue;
    let open = i;
    while (open < tokens.length && tokens[open]!.type !== "{") open++;
    if (open < cursor && cursor <= partner[open]!) className = tokens[i + 1]?.text;
  }

  const inside = own.filter(
    (d) => (d.kind === "variable" || d.kind === "parameter") && d.from < cursor && cursor <= d.to,
  );
  const members = className ? membersOfClass(declarations, className) : [];
  const global = own.filter((d) => d.kind === "function" || (d.kind === "variable" && d.from === 0 && d.to === tokens.length));
  // The innermost declaration of a name wins.
  const visible = new Map<string, Declaration>();
  for (const d of [...inside.toReversed(), ...members, ...global, ...declarations.filter((x) => x.kind === "class")]) {
    if (!visible.has(d.name)) visible.set(d.name, d);
  }
  return { tokens, before: tokens.slice(0, cursor), declarations, visible: [...visible.values()], className };
}

function membersOfClass(declarations: Declaration[], name: string): Declaration[] {
  const found: Declaration[] = [];
  const seen = new Set<string>();
  for (let c: string | undefined = name; c && !seen.has(c); ) {
    seen.add(c);
    found.push(...declarations.filter((d) => d.owner === c));
    c = declarations.find((d) => d.kind === "class" && d.name === c)?.superName;
  }
  return found;
}

/** The text of a line up to the cursor, and everything before it. */
function textBefore(source: string, line: number, col: number): string {
  const lines = source.split("\n");
  return [...lines.slice(0, line - 1), (lines[line - 1] ?? "").slice(0, col - 1)].join("\n");
}

function inCommentOrString(text: string): boolean {
  const last = highlight(text).at(-1);
  if (!last) return false;
  if (last.kind === "comment") return !(last.text.startsWith("/*") && last.text.length >= 4 && last.text.endsWith("*/"));
  const quote = last.text[0];
  return last.kind === "literal" && (quote === '"' || quote === "'") && !/^(["'])(?:\\.|(?!\1)[^\\])*\1$/.test(last.text);
}

// ---------- the built-ins ----------

let builtinCache: Map<string, Entry[]> | undefined;
/** Every reference entry by name. A name can be both a value and a function. */
function builtins(): Map<string, Entry[]> {
  if (!builtinCache) {
    builtinCache = new Map();
    for (const section of referenceSections()) {
      for (const entry of section.entries) {
        const list = builtinCache.get(entry.name) ?? [];
        builtinCache.set(entry.name, [...list, entry]);
      }
    }
  }
  return builtinCache;
}
const builtinFunction = (name: string) => builtins().get(name)?.find((e) => e.kind === "function");
const builtinValue = (name: string) => builtins().get(name)?.find((e) => e.kind !== "function");

const normalise = classTable([], new Diagnostics()).normalise;

// ---------- types and members ----------

type Member = {
  name: string;
  kind: "field" | "method";
  type: string;
  isStatic: boolean;
  entry?: Entry; // a built-in
  declaration?: Declaration; // from a class
};

/** What can follow a dot after a value (or a class name) of this type. */
function membersOf(c: Context, written: string, isStatic: boolean): Member[] {
  const type = normalise(written) ?? written;
  if (type.endsWith("[]")) return [{ name: "length", kind: "field", type: "int", isStatic: false }];

  const own = membersOfClass(c.declarations, type);
  if (own.length > 0) {
    return own
      .filter((d) => d.name !== type && !!d.isStatic === isStatic)
      .map((d) => ({
        name: d.name, kind: d.kind === "method" ? "method" : "field", type: d.type, isStatic: !!d.isStatic,
        declaration: d, entry: builtins().get(`${type}.${d.name}`)?.[0],
      }));
  }
  if (isStatic) return [];
  const { base, args } = splitGeneric(type);
  const fill = (t: string) => t.replace(/\b[TKV]\b/g, (v) => args[v === "V" ? 1 : 0] ?? v);
  return [...builtins()].flatMap(([name, entries]): Member[] => {
    if (!name.startsWith(base + ".")) return [];
    return entries.map((entry) => ({
      name: name.slice(base.length + 1),
      kind: entry.kind === "function" ? "method" : "field",
      type: fill(entry.overloads[0]?.result ?? entry.type ?? "void"),
      isStatic: false,
      entry,
    }));
  });
}

type Value = { type: string; isStatic: boolean };

/** The type of the expression that ends just before the token at `end`. */
function typeBefore(c: Context, end: number): Value | undefined {
  const tokens = c.before;
  const partner = partners(tokens);
  const chain: { token: Token; call: boolean; indexes: number; created: boolean }[] = [];
  for (let i = end - 1; i >= 0; ) {
    let indexes = 0;
    let call = false;
    while (tokens[i]?.type === "]" && partner[i]! < i) {
      indexes++;
      i = partner[i]! - 1;
    }
    if (tokens[i]?.type === ")" && partner[i]! < i) {
      call = true;
      i = partner[i]! - 1;
    }
    const token = tokens[i];
    if (!token || !["ident", "this", "stringLit", ...TYPE_KEYWORDS].includes(token.type)) return undefined;
    const created = tokens[i - 1]?.type === "new";
    chain.unshift({ token, call, indexes, created });
    if (tokens[i - 1]?.type !== ".") break;
    i -= 2;
  }

  let value: Value | undefined;
  for (const [n, step] of chain.entries()) {
    const name = step.token.text;
    if (n === 0) value = first(c, step.token, step.call, step.created);
    else {
      const member = membersOf(c, value!.type, value!.isStatic).find(
        (m) => m.name === name && (m.kind === "method") === step.call,
      );
      value = member && { type: member.type, isStatic: false };
    }
    if (!value) return undefined;
    // `new int[2]` makes an array; elsewhere each [ ] takes one level away.
    for (let k = 0; k < step.indexes && !step.created; k++) {
      value = { type: value.type.replace(/\[\]$/, ""), isStatic: false };
    }
  }
  return value;
}

function first(c: Context, token: Token, call: boolean, created: boolean): Value | undefined {
  const name = token.text;
  const value = (type: string | undefined) => (type ? { type, isStatic: false } : undefined);
  if (token.type === "stringLit") return value("String");
  if (token.type === "this") return value(c.className);
  if (created) return value(name);
  const declared = c.visible.find((d) => d.name === name && (d.kind === "function" || d.kind === "method") === call);
  if (declared?.kind === "class") return { type: name, isStatic: true };
  if (declared) return value(declared.type);
  if (call) return value(builtinFunction(name)?.overloads[0]?.result);
  return value(builtinValue(name)?.type);
}

// ---------- completions ----------

const PRIMITIVE_TYPES = [...TYPE_KEYWORDS, "String", "void"];
const OBJECT_TYPES = [
  "ArrayList", "HashMap", "IntList", "FloatList", "StringList", "IntDict", "FloatDict", "StringDict",
  "PImage", "PGraphics", "PFont", "PrintWriter", "BufferedReader",
];

const SNIPPETS: [string, string, string][] = [
  ["for loop", "for (int ${1:i} = 0; ${1:i} < ${2:count}; ${1:i}++) {\n\t$0\n}", "Counting loop"],
  ["if else", "if (${1:condition}) {\n\t$2\n} else {\n\t$0\n}", "Choose between two blocks"],
  ["while loop", "while (${1:condition}) {\n\t$0\n}", "Loop while a condition holds"],
  ["setup and draw", "void setup() {\n\tsize(${1:400}, ${2:300});\n}\n\nvoid draw() {\n\t$0\n}", "An animated program"],
  ["class", "class ${1:Name} {\n\t${1:Name}() {\n\t\t$0\n\t}\n}", "A class with a constructor"],
];

const shown = (d: Declaration): string => {
  if (d.kind === "class") return `class ${d.name}${d.superName ? ` extends ${d.superName}` : ""}`;
  if (d.params) {
    const params = d.params.map((p) => `${p.type} ${p.name}`).join(", ");
    return `${d.type} ${d.name}(${params})`;
  }
  return `${d.type} ${d.name}`;
};

/** `name(${1:x}, ${2:y})` for the first overload. */
function callSnippet(name: string, params: string[]): string {
  const names = params.map((p, i) => `\${${i + 1}:${p.split(" ").at(-1)}}`);
  return `${name}(${names.join(", ")})`;
}

function fromDeclaration(d: Declaration): Suggestion {
  const called = d.kind === "function" || d.kind === "method";
  return {
    label: d.name,
    kind: d.kind === "parameter" ? "variable" : d.kind,
    insert: called ? callSnippet(d.name, d.params!.map((p) => `${p.type} ${p.name}`)) : d.name,
    detail: shown(d),
  };
}

function fromEntry(label: string, entry: Entry, kind: Suggestion["kind"]): Suggestion {
  return {
    label,
    kind,
    insert: entry.kind === "function" ? callSnippet(label, entry.overloads[0]!.params) : label,
    detail: entry.signatures[0] + (entry.signatures.length > 1 ? `  (+${entry.signatures.length - 1} more)` : ""),
    doc: entry.doc,
  };
}

export function completions(source: string, line: number, col: number): Suggestion[] {
  const text = textBefore(source, line, col);
  if (inCommentOrString(text)) return [];
  const typed = /[A-Za-z_]\w*$/.exec(text)?.[0] ?? "";
  const c = context(source, line, col - typed.length);
  const unique = (list: Suggestion[]) => [...new Map(list.map((s) => [s.label, s])).values()];

  if (c.before.at(-1)?.type === ".") {
    const value = typeBefore(c, c.before.length - 1);
    if (!value) return [];
    return unique(membersOf(c, value.type, value.isStatic).map((m) =>
      m.entry
        ? fromEntry(m.name, m.entry, m.kind)
        : m.declaration ? fromDeclaration(m.declaration) : { label: m.name, kind: m.kind, insert: m.name, detail: `${m.type} ${m.name}` },
    ));
  }

  const globals = referenceSections().flatMap((s) => (s.id === "callbacks" ? [] : s.entries)).filter((e) => !e.name.includes("."));
  const simple = (label: string, kind: Suggestion["kind"]): Suggestion => ({ label, kind, insert: label });
  const depth = c.before.reduce((n, t) => n + (t.type === "{" ? 1 : t.type === "}" ? -1 : 0), 0);
  const callbacks = referenceSections().find((s) => s.id === "callbacks")!.entries.map((e): Suggestion => ({
    label: `void ${e.name}`,
    kind: "snippet",
    insert: `void ${e.name}(${e.name === "mouseWheel" ? "float ${1:amount}" : ""}) {\n\t$0\n}`,
    detail: e.signatures[0],
    doc: e.doc,
  }));

  // Later entries replace earlier ones with the same name, so the program's own come last.
  return unique([
    ...(KEYWORDS as readonly string[]).map((k) => simple(k, "keyword")),
    ...PRIMITIVE_TYPES.map((t) => simple(t, "type")),
    ...OBJECT_TYPES.map((t) => simple(t, "class")),
    ...Object.keys(LIBRARY).map((t) => simple(t, "class")),
    ...globals.filter((e) => e.kind !== "function").map((e) => fromEntry(e.name, e, e.kind === "constant" ? "constant" : "variable")),
    ...globals.filter((e) => e.kind === "function").map((e) => fromEntry(e.name, e, "function")),
    ...SNIPPETS.map(([label, insert, detail]): Suggestion => ({ label, kind: "snippet", insert, detail })),
    ...(depth === 0 ? callbacks : []),
    ...c.visible.map(fromDeclaration),
  ]);
}

// ---------- hover and definition ----------

type Found = { name: string; start: number; end: number; declaration?: Declaration; entry?: Entry };

/** The word under the cursor, and what it names. */
function lookUp(source: string, line: number, col: number): Found | undefined {
  const row = source.split("\n")[line - 1] ?? "";
  const word = [...row.matchAll(/[A-Za-z_]\w*/g)].find((m) => m.index < col && col <= m.index + m[0].length + 1);
  if (!word || inCommentOrString(textBefore(source, line, word.index + 2))) return undefined;
  const name = word[0];
  const start = word.index + 1;
  const c = context(source, line, start);
  const called = /^\s*\(/.test(row.slice(word.index + name.length));
  const place = { name, start, end: start + name.length };

  // Standing on a declaration itself.
  const here = c.declarations.find((d) => d.name === name && d.line === line && d.col === start);
  if (here && !libraryDeclarations.includes(here)) return { ...place, declaration: here };

  if (c.before.at(-1)?.type === ".") {
    const value = typeBefore(c, c.before.length - 1);
    const member = value && membersOf(c, value.type, value.isStatic).find((m) => m.name === name);
    return member && { ...place, declaration: member.declaration, entry: member.entry };
  }
  if ((KEYWORDS as readonly string[]).includes(name)) return undefined;
  const declaration =
    c.visible.find((d) => d.name === name && (d.kind === "function" || d.kind === "method") === called) ??
    c.visible.find((d) => d.name === name);
  if (declaration) return { ...place, declaration };
  const entry = (called ? builtinFunction(name) : builtinValue(name)) ?? builtins().get(name)?.[0];
  return entry && { ...place, entry };
}

export function hoverAt(source: string, line: number, col: number) {
  const found = lookUp(source, line, col);
  if (!found) return undefined;
  const { declaration, entry, start, end } = found;
  const code = entry ? entry.signatures : [shown(declaration!)];
  return { code, doc: entry?.doc, start, end };
}

export function definitionAt(source: string, line: number, col: number) {
  const d = lookUp(source, line, col)?.declaration;
  if (!d || libraryDeclarations.includes(d)) return undefined;
  return { line: d.line, col: d.col, length: d.name.length };
}

// ---------- parameter help ----------

export type Signature = { label: string; params: string[]; doc?: string };

export function signatureAt(source: string, line: number, col: number) {
  const text = textBefore(source, line, col);
  if (highlight(text).at(-1)?.kind === "comment" && inCommentOrString(text)) return undefined;
  const c = context(source, line, col);
  const tokens = c.before;
  // Walk back to the "(" that is still open, counting the commas at its level.
  let open = -1;
  let commas = 0;
  for (let i = tokens.length - 1, depth = 0; i >= 0; i--) {
    const type = tokens[i]!.type;
    if (type === ")" || type === "]" || type === "}") depth++;
    else if (type === "(" || type === "[" || type === "{") {
      if (depth > 0) depth--;
      else if (type === "(") {
        open = i;
        break;
      } else if (type === "{" && tokens[i - 1]?.type === ")") break; // the start of a body
      else commas = 0; // inside [ ] or {1, 2}: the call is further out
    } else if (type === "," && depth === 0) commas++;
    else if (type === ";" && depth === 0) break;
  }
  const callee = tokens[open - 1];
  if (open < 0 || callee?.type !== "ident") return undefined;
  const name = callee.text;
  const before = tokens[open - 2]?.type;
  if (before && TYPE_STARTS.has(before)) return undefined; // a function being declared

  const ofDeclaration = (d: Declaration): Signature => ({
    label: shown(d),
    params: d.params!.map((p) => `${p.type} ${p.name}`),
  });
  const ofEntry = (e: Entry): Signature[] => e.overloads.map((o, i) => ({ label: e.signatures[i]!, params: o.params, doc: e.doc }));

  let signatures: Signature[] = [];
  if (before === ".") {
    const value = typeBefore(c, open - 2);
    const members = value ? membersOf(c, value.type, value.isStatic).filter((m) => m.name === name && m.kind === "method") : [];
    signatures = members[0]?.entry ? ofEntry(members[0].entry) : members.flatMap((m) => (m.declaration ? [ofDeclaration(m.declaration)] : []));
  } else if (before === "new") {
    const library = builtins().get(name)?.find((e) => e.kind === "function");
    const own = c.declarations.some((d) => d.name === name && d.kind === "class" && !libraryDeclarations.includes(d));
    // Constructors have no return type, so they are read from the tokens directly.
    signatures = library && !own ? ofEntry(library) : constructors(c.tokens, name);
  } else {
    const own = c.declarations.filter((d) => d.name === name && (d.kind === "function" || (d.kind === "method" && d.owner === c.className)));
    const builtin = builtinFunction(name);
    signatures = own.length ? own.map(ofDeclaration) : builtin ? ofEntry(builtin) : [];
  }
  if (signatures.length === 0) return undefined;
  const fits = signatures.findIndex((s) => s.params.length > commas);
  return { signatures, active: Math.max(fits, 0), param: commas };
}

function constructors(tokens: Token[], name: string): Signature[] {
  const partner = partners(tokens);
  return tokens.flatMap((t, i): Signature[] => {
    const isConstructor =
      t.text === name && tokens[i + 1]?.type === "(" && ["{", "}", ";", undefined].includes(tokens[i - 1]?.type);
    if (!isConstructor || tokens[partner[i + 1]! + 1]?.type !== "{") return [];
    const params: string[] = [];
    for (let p = i + 2; p < partner[i + 1]!; p++) {
      const param = typeAt(tokens, p);
      if (param && tokens[param.next]?.type === "ident") {
        params.push(`${param.type} ${tokens[param.next]!.text}`);
        p = param.next;
      }
    }
    return [{ label: `new ${name}(${params.join(", ")})`, params }];
  });
}
