// The symbol table: nested scopes during checking, and a flat record of every symbol.
import type { Type } from "./ast.ts";
import type { Pos } from "./diagnostics.ts";

export type Sym = { name: string; type: Type; scope: string; depth: number; slot: number; pos: Pos };

export class Symbols {
  all: Sym[] = [];
  private scopes: { name: string; names: Map<string, Sym> }[] = [{ name: "global", names: new Map() }];

  /** Opens a nested scope. */
  enter(name: string): void {
    this.scopes.push({ name, names: new Map() });
  }

  exit(): void {
    this.scopes.pop();
  }

  /** Returns undefined if the name already exists in the current scope. */
  declare(name: string, type: Type, pos: Pos): Sym | undefined {
    const scope = this.scopes[this.scopes.length - 1]!;
    if (scope.names.has(name)) return undefined;
    const symbol: Sym = { name, type, scope: scope.name, depth: this.scopes.length - 1, slot: this.all.length, pos };
    scope.names.set(name, symbol);
    this.all.push(symbol);
    return symbol;
  }

  /** Searches from the innermost scope outwards. */
  lookup(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const symbol = this.scopes[i]!.names.get(name);
      if (symbol) return symbol;
    }
    return undefined;
  }

  table(): string {
    const rows = [["name", "type", "scope", "depth", "slot", "line"]];
    for (const s of this.all) rows.push([s.name, s.type, s.scope, String(s.depth), String(s.slot), String(s.pos.line)]);
    const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => r[c]!.length)));
    return rows.map((r) => r.map((cell, c) => cell.padEnd(widths[c]!)).join("  ").trimEnd()).join("\n") + "\n";
  }
}
