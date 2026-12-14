// Error reporting shared by every phase.

export type Pos = { line: number; col: number }; // both 1-based
export type ErrorKind = "lexical" | "syntax" | "semantic" | "runtime";
export type Diagnostic = { kind: ErrorKind; pos: Pos; message: string };

/** Splits source into lines the same way the lexer counts them. */
export function sourceLines(source: string): string[] {
  return source.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
}

export function renderDiagnostic(d: Diagnostic, lines: string[]): string {
  const line = lines[d.pos.line - 1] ?? "";
  // Keep tabs in the caret line so the caret lines up under the source.
  const padding = line.slice(0, d.pos.col - 1).replace(/[^\t]/g, " ");
  return `${d.kind} error at ${d.pos.line}:${d.pos.col}: ${d.message}\n    ${line}\n    ${padding}^\n`;
}

export class Diagnostics {
  items: Diagnostic[] = [];

  add(kind: ErrorKind, pos: Pos, message: string): void {
    this.items.push({ kind, pos, message });
  }

  get hasErrors(): boolean {
    return this.items.length > 0;
  }

  render(source: string): string {
    const lines = sourceLines(source);
    return this.items.map((d) => renderDiagnostic(d, lines)).join("");
  }
}
