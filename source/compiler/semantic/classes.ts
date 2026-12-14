// What the compiler knows about each class and function, gathered before any body is checked.
import type { ClassDecl, Func } from "../parser/ast.ts";
import type { Diagnostics } from "../shared/diagnostics.ts";
import type { Type } from "../shared/types.ts";

export type FieldInfo = { name: string; type: Type; index: number; final: boolean };

export type MethodInfo = {
  name: string;
  key: string; // "move(float)": methods with the same key override each other
  label: string; // unique name of the compiled code, e.g. "Ball.move(float)"
  params: Type[];
  result: Type;
  isStatic: boolean;
  decl: Func;
};

export type ClassInfo = {
  name: string;
  superName?: string;
  fields: Map<string, FieldInfo>; // inherited fields included
  fieldTypes: Type[]; // by index
  methods: MethodInfo[]; // declared here, not inherited
  constructors: MethodInfo[];
  vtable: Map<string, string>; // method key -> label, inherited included
  decl: ClassDecl;
};

export const signature = (name: string, params: Type[]) => `${name}(${params.join(",")})`;

export type Classes = ReturnType<typeof classTable>;

/** Type names that belong to the system and cannot be used for classes. */
const RESERVED = [
  "String", "ArrayList", "HashMap", "IntList", "FloatList", "StringList", "IntDict", "FloatDict", "StringDict",
  "Integer", "Float", "Boolean", "Character", "Double", "Byte", "PImage", "PFont", "PGraphics", "PrintWriter",
  "BufferedReader",
];

const ALIASES: Record<string, Type> = {
  IntList: "ArrayList<int>", FloatList: "ArrayList<float>", StringList: "ArrayList<String>",
  IntDict: "HashMap<String,int>", FloatDict: "HashMap<String,float>", StringDict: "HashMap<String,String>",
  Integer: "int", Float: "float", Boolean: "boolean", Character: "char", Double: "double", Byte: "byte",
};

export const NATIVE_TYPES = ["String", "PFont", "PImage", "PGraphics", "PrintWriter", "BufferedReader"];

export function classTable(declarations: ClassDecl[], diags: Diagnostics) {
  const classes = new Map<string, ClassInfo>();

  for (const decl of declarations) {
    if (RESERVED.includes(decl.name)) diags.add("semantic", decl.pos, `'${decl.name}' is a built-in type name`);
    else if (classes.has(decl.name)) diags.add("semantic", decl.pos, `class '${decl.name}' is declared twice`);
    else {
      classes.set(decl.name, {
        name: decl.name, superName: decl.superName, decl,
        fields: new Map(), fieldTypes: [], methods: [], constructors: [], vtable: new Map(),
      });
    }
  }

  /** Superclasses before subclasses; unknown and circular parents are cut off. */
  const ordered: ClassInfo[] = [];
  const visit = (c: ClassInfo, path: Set<ClassInfo>) => {
    if (ordered.includes(c)) return;
    path.add(c);
    if (c.superName) {
      const parent = classes.get(c.superName);
      if (!parent) {
        diags.add("semantic", c.decl.pos, `unknown superclass '${c.superName}'`);
        c.superName = undefined;
      } else if (path.has(parent)) {
        diags.add("semantic", c.decl.pos, `class '${c.name}' inherits from itself`);
        c.superName = undefined;
      } else visit(parent, path);
    }
    if (!ordered.includes(c)) ordered.push(c);
  };
  classes.forEach((c) => visit(c, new Set()));

  /** Inheritance steps from `sub` up to `base`, or Infinity. */
  function distance(sub: Type, base: Type): number {
    let steps = 0;
    for (let c = classes.get(sub); c; c = c.superName ? classes.get(c.superName) : undefined, steps++) {
      if (c.name === base) return steps;
    }
    return Infinity;
  }

  /** All methods called `name` visible in a class; overridden ones appear once. */
  function methodsNamed(className: string, name: string): MethodInfo[] {
    const found = new Map<string, MethodInfo>();
    for (let c = classes.get(className); c; c = c.superName ? classes.get(c.superName) : undefined) {
      for (const m of c.methods) if (m.name === name && !found.has(m.key)) found.set(m.key, m);
    }
    return [...found.values()];
  }

  /** Turns a written type into its standard form, or reports it as unknown. */
  function normalise(type: Type): Type | undefined {
    if (type.endsWith("[]")) {
      const element = normalise(type.slice(0, -2));
      return element && element !== "void" ? element + "[]" : undefined;
    }
    const open = type.indexOf("<");
    if (open >= 0) {
      const base = type.slice(0, open);
      // Split the arguments at the commas that are not inside another <...>.
      const parts: string[] = [""];
      let depth = 0;
      for (const c of type.slice(open + 1, -1)) {
        if (c === "<") depth++;
        if (c === ">") depth--;
        if (c === "," && depth === 0) parts.push("");
        else parts[parts.length - 1] += c;
      }
      const args = parts.map(normalise);
      const wanted = base === "ArrayList" ? 1 : base === "HashMap" ? 2 : 0;
      if (args.length !== wanted || args.some((a) => !a || a === "void")) return undefined;
      return `${base}<${args.join(",")}>`;
    }
    if (ALIASES[type]) return ALIASES[type];
    const known = ["void", "boolean", "byte", "char", "color", "int", "float", "double", "ArrayList", "HashMap"];
    return known.includes(type) || NATIVE_TYPES.includes(type) || classes.has(type) ? type : undefined;
  }

  return { classes, ordered, distance, methodsNamed, normalise };
}
