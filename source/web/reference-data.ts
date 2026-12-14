// What the reference page and the editor know about the built-ins: names and
// types from the compiler's own tables, so they cannot fall out of step with the
// language, and descriptions from docs/.
import type { Func } from "../compiler/parser/ast.ts";
import { type Builtin, constants, exists, listBuiltins, properties, variables } from "../compiler/builtins/index.ts";
import { CALLBACKS } from "../compiler/semantic/checker.ts";
import { Diagnostics } from "../compiler/shared/diagnostics.ts";
import { lex } from "../compiler/lexer/lexer.ts";
import { LIBRARY } from "../compiler/builtins/library.ts";
import { parse } from "../compiler/parser/parser.ts";
import { DOCS } from "./docs.ts";

/** One way of calling a function. `params` are "type name", or just the type. */
export type Overload = { label: string; params: string[]; result: string };
export type Entry = {
  name: string;
  kind: "function" | "value" | "constant";
  type?: string; // of a value or constant
  doc?: string;
  signatures: string[]; // how it is written
  overloads: Overload[]; // for functions, in the same order as the signatures
};
export type Section = { id: string; title: string; note?: string; entries: Entry[] };

/** The order of the sections; any group missing here is added at the end. */
const ORDER = [
  "Callbacks", "Canvas", "Colour and style", "Shapes", "Transforms", "Text and fonts", "Images and pixels",
  "Off-screen graphics", "Saving pictures", "Files", "Loop, time and cursor", "Math", "Random and noise",
  "String methods", "String functions", "Conversion", "Printing", "Input", "Array functions", "Lists", "Maps",
  "PVector", "System values", "Constants",
];

const NOTES: Record<string, string> = {
  Callbacks: "Define any of these and the system calls it.",
  Canvas: "The canvas starts 100 by 100 pixels.",
  "Off-screen graphics": "A PGraphics also has every drawing function, called as g.circle(...), between beginDraw() and endDraw().",
  "String methods": "A method line shows the type, then the method.",
  PVector: "A two or three dimensional vector, written in Sketch itself.",
  "System values": "Read these like variables. The system keeps them up to date.",
};

const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const returns = (type: string) => (type === "void" ? "" : ` → ${type}`);

/** A function before its parameter names are filled in. */
type Raw = { before: string; params: { type: string; name?: string }[]; result: string; after: string };
const write = (raw: Raw, names?: string[]) => {
  const params = raw.params.map((p, i) => [p.type, names?.[i] ?? p.name].filter(Boolean).join(" "));
  return { label: `${raw.before}(${params.join(", ")})${raw.after}`, params, result: raw.result };
};

function builtin(b: Builtin): Raw {
  const method = b.name.split(".")[1];
  const params = (method === undefined ? b.params : b.params.slice(1)).map((type) => ({ type }));
  const before = method === undefined ? b.name : `${b.params[0]} .${method}`;
  return { before, params, result: b.result, after: returns(b.result) };
}

function collect(): Section[] {
  type Pending = { kind: Entry["kind"]; type?: string; values: string[]; functions: Map<string, Raw> };
  const groups = new Map<string, Map<string, Pending>>();
  const entry = (group: string, name: string, kind: Entry["kind"], type?: string) => {
    const entries = groups.get(group) ?? new Map<string, Pending>();
    groups.set(group, entries);
    const found = entries.get(name) ?? { kind, type, values: [], functions: new Map<string, Raw>() };
    entries.set(name, found);
    return found;
  };
  const call = (group: string, name: string, raw: Raw) => {
    const functions = entry(group, name, "function").functions;
    const key = write(raw).label;
    if (!functions.has(key)) functions.set(key, raw);
  };

  for (const [name, params] of Object.entries(CALLBACKS)) {
    call("Callbacks", name, {
      before: `void ${name}`, params: params.map((type) => ({ type, name: "amount" })), result: "void", after: "",
    });
  }
  for (const b of listBuiltins()) {
    // A graphics buffer repeats the drawing functions; the section note says so.
    if (b.name.startsWith("PGraphics.") && exists(b.name.slice("PGraphics.".length))) continue;
    call(b.group || "Other", b.name, builtin(b));
  }

  const diagnostics = new Diagnostics();
  const library = parse(lex(LIBRARY.PVector!, diagnostics), diagnostics).classes[0]!;
  const params = (f: Func) => f.params.map((p) => ({ type: p.type, name: p.name }));
  for (const f of library.constructors) {
    call("PVector", "PVector", { before: "new PVector", params: params(f), result: "PVector", after: "" });
  }
  for (const f of library.fields) {
    entry("PVector", `PVector.${f.name}`, "value", f.type).values.push(`PVector .${f.name} → ${f.type}`);
  }
  for (const f of library.methods) {
    const before = f.isStatic ? `PVector.${f.name}` : `PVector .${f.name}`;
    call("PVector", `PVector.${f.name}`, { before, params: params(f), result: f.returnType, after: returns(f.returnType) });
  }

  for (const v of variables.values()) entry("System values", v.name, "value", v.result).values.push(`${v.result} ${v.name}`);
  for (const p of properties.values()) {
    entry("System values", p.name, "value", p.result).values.push(`${p.name.replace(".", " .")} → ${p.result}`);
  }
  for (const [name, c] of constants) {
    entry("Constants", name, "constant", c.type).values.push(`${c.type} ${name} = ${c.value}`);
  }

  const rank = (title: string) => (ORDER.indexOf(title) + ORDER.length + 1) % (ORDER.length + 1);
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([title, entries]) => {
      const id = slug(title);
      return {
        id,
        title,
        note: NOTES[title],
        entries: [...entries].map(([name, found]): Entry => {
          const docs = DOCS[id]?.[name];
          // Parameter names written in the language itself win over the documented ones.
          const overloads = [...found.functions.values()].map((raw, i) =>
            write(raw, raw.params.every((p) => p.name) ? undefined : docs?.params?.[i]));
          return {
            name,
            kind: found.kind,
            type: found.type,
            doc: docs?.doc,
            signatures: found.kind === "function" ? overloads.map((o) => o.label) : found.values,
            overloads,
          };
        }),
      };
    });
}

let cache: Section[] | undefined;
export const referenceSections = (): Section[] => (cache ??= collect());

/** Section addresses, for the router. */
export const SECTION_IDS: string[] = referenceSections().map((s) => s.id);
