// Part of semantic analysis: a local variable declared without a value must be
// given one on every path before it is read (Java's "definite assignment").
//
// The walk carries the set of variables that might still have no value. Paths
// join by taking the union, and code that cannot be reached has an empty set.
// Globals and fields start at zero or null, so they are never in the set.
import type { Expr, Stmt } from "../parser/ast.ts";
import type { Checked } from "./checker.ts";
import type { Diagnostics } from "../shared/diagnostics.ts";
import type { Sym } from "./symbols.ts";

type Missing = Set<Sym>;
/** Where `break` and `continue` lead, with the sets that arrive there. */
type Jumps = { breaks: Missing; continues?: Missing };

export function checkAssigned(checked: Checked, diags: Diagnostics): void {
  const { program, refs } = checked;
  let missing: Missing = new Set();
  const targets: Jumps[] = [];

  const symbolOf = (node: Expr | Stmt): Sym | undefined => {
    const ref = refs.get(node as Expr);
    return ref?.kind === "var" ? ref.sym : undefined;
  };
  const add = (into: Missing, from: Missing) => from.forEach((s) => into.add(s));

  /** Reports every read in an expression of a variable that may have no value. */
  function read(e: Expr | undefined): void {
    if (!e) return;
    if (e.kind === "var") {
      const symbol = symbolOf(e);
      if (symbol && missing.has(symbol)) {
        diags.add("semantic", e.pos, `'${symbol.name}' might not have been given a value`);
        missing.delete(symbol); // report it once
      }
      return;
    }
    // Visit every expression inside this one.
    for (const child of Object.values(e).flat()) {
      if (child && typeof child === "object" && "kind" in child) read(child as Expr);
    }
  }

  function loop(cond: Expr | undefined, body: Stmt, update: Stmt[] = []): void {
    read(cond);
    const endless = !cond || (cond.kind === "bool" && cond.value);
    // The condition may be false at once, so the body guarantees nothing.
    const skipped = new Set(missing);
    const jumps: Jumps = { breaks: new Set(), continues: new Set() };
    targets.push(jumps);
    stmt(body);
    targets.pop();
    add(missing, jumps.continues!);
    update.forEach(stmt);
    // An endless loop is only left through `break`.
    missing = jumps.breaks;
    if (!endless) add(missing, skipped);
  }

  function stmt(s: Stmt): void {
    switch (s.kind) {
      case "varDecl": {
        read(s.init);
        const symbol = symbolOf(s);
        if (!symbol || symbol.global) return;
        if (s.init) missing.delete(symbol);
        else missing.add(symbol);
        return;
      }
      case "assign": {
        // `x = v` gives x a value; `x += v` and `a[i] = v` read their target.
        const symbol = s.op === "=" && s.target.kind === "var" ? symbolOf(s.target) : undefined;
        if (!symbol) read(s.target);
        read(s.value);
        if (symbol) missing.delete(symbol);
        return;
      }
      case "exprStmt":
        return read(s.expr);
      case "block":
        return s.body.forEach(stmt);
      case "if": {
        read(s.cond);
        const otherwise = new Set(missing);
        stmt(s.then);
        const afterThen = missing;
        missing = otherwise;
        if (s.orElse) stmt(s.orElse);
        return add(missing, afterThen);
      }
      case "while":
        return loop(s.cond, s.body);
      case "for":
        s.init.forEach(stmt);
        return loop(s.cond, s.body, s.update);
      case "foreach": {
        read(s.list);
        const skipped = new Set(missing);
        targets.push({ breaks: new Set(), continues: new Set() });
        stmt(s.body);
        targets.pop();
        missing = skipped;
        return;
      }
      case "switch": {
        read(s.value);
        const entry = new Set(missing);
        const jumps: Jumps = { breaks: new Set() };
        targets.push(jumps);
        missing = new Set();
        for (const group of s.cases) {
          add(missing, entry); // reached from the top, or from the case above
          group.body.forEach(stmt);
        }
        targets.pop();
        add(missing, jumps.breaks);
        if (!s.cases.some((c) => c.values.includes("default"))) add(missing, entry);
        return;
      }
      case "return":
        read(s.value);
        missing = new Set();
        return;
      case "break":
        add(targets[targets.length - 1]!.breaks, missing);
        missing = new Set();
        return;
      case "continue":
        add([...targets].reverse().find((t) => t.continues)!.continues!, missing);
        missing = new Set();
        return;
    }
  }

  const bodies = [
    program.statements,
    ...program.functions.map((f) => f.body.body),
    ...program.classes.flatMap((c) => [...c.methods, ...c.constructors].map((f) => f.body.body)),
  ];
  for (const body of bodies) {
    missing = new Set();
    body.forEach(stmt);
  }
}
