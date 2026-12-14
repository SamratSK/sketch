// The symbol table: nested scopes during checking, and a flat record of every symbol.
import type { Pos } from "../shared/diagnostics.ts";
import type { Type } from "../shared/types.ts";

export type Sym = {
  id: number; // position in the table
  name: string;
  type: Type;
  scope: string;
  scopeId: number; // tells apart two scopes with the same name
  path: string; // the scopes from the outside in, such as "setup > loop"
  depth: number;
  global: boolean; // globals live for the whole run; the rest live in a function's frame
  slot: number;
  final: boolean;
  library: boolean; // part of the built-in library, hidden from the table
  pos: Pos;
};

export class Symbols {
  all: Sym[] = [];
  globalTypes: Type[] = []; // the type of each global slot
  localCount = 0; // slots used so far by the current function
  library = false; // set while checking built-in library classes
  private scopes = [{ id: 0, name: "global", names: new Map<string, Sym>() }];
  private opened = 0;

  /** Opens a nested scope. */
  enter(name: string): void {
    this.scopes.push({ id: ++this.opened, name, names: new Map() });
  }

  exit(): void {
    this.scopes.pop();
  }

  /** Returns undefined if the name already exists in the current scope. */
  declare(name: string, type: Type, pos: Pos, final = false): Sym | undefined {
    const scope = this.scopes[this.scopes.length - 1]!;
    if (scope.names.has(name)) return undefined;
    const depth = this.scopes.length - 1;
    const global = depth === 0;
    const slot = global ? this.globalTypes.push(type) - 1 : this.localCount++;
    const path = this.scopes.slice(1).map((s) => s.name).join(" > ") || "global";
    const symbol: Sym = {
      id: this.all.length, name, type, scope: scope.name, scopeId: scope.id, path, depth, global, slot, final,
      library: this.library, pos,
    };
    scope.names.set(name, symbol);
    this.all.push(symbol);
    return symbol;
  }

  /** Searches the function's own scopes only, from the innermost outwards. */
  lookupLocal(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 1; i--) {
      const symbol = this.scopes[i]!.names.get(name);
      if (symbol) return symbol;
    }
    return undefined;
  }

  lookupGlobal(name: string): Sym | undefined {
    return this.scopes[0]!.names.get(name);
  }

  table(): string {
    const rows = [["name", "type", "scope", "depth", "storage", "slot", "line"]];
    for (const s of this.all.filter((x) => !x.library)) {
      rows.push([
        s.name, (s.final ? "final " : "") + s.type, s.scope, String(s.depth),
        s.global ? "global" : "local", String(s.slot), String(s.pos.line),
      ]);
    }
    const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => r[c]!.length)));
    return rows.map((r) => r.map((cell, c) => cell.padEnd(widths[c]!)).join("  ").trimEnd()).join("\n") + "\n";
  }
}
