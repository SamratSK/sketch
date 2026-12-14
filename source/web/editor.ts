// The program editor: Monaco, themed like the rest of the site, with completion,
// hover, parameter help, go to definition and errors as you type. It is loaded
// on demand, being far larger than everything else together.
import "monaco-editor/features/register.all.js";
import { editor, KeyCode, KeyMod, languages, MarkerSeverity, Range } from "monaco-editor/editor/editor.api.js";
import type { Diagnostic } from "../compiler/shared/diagnostics.ts";
import { compile } from "../compiler/pipeline.ts";
import { completions, definitionAt, hoverAt, signatureAt, type Suggestion } from "./assist.ts";
import { type Kind, tokenizeLine } from "./highlight.ts";
import { onSourceChange, program } from "./program.ts";
import type { Place } from "./follow.ts";

const worker = () => new Worker("./editor.worker.js", { type: "module" });
(self as { MonacoEnvironment?: unknown }).MonacoEnvironment = { getWorker: worker };

// ---------- the language ----------

languages.register({ id: "sketch" });

const pairs = [
  { open: "{", close: "}" }, { open: "[", close: "]" }, { open: "(", close: ")" },
  { open: '"', close: '"', notIn: ["comment", "literal"] }, { open: "'", close: "'", notIn: ["comment", "literal"] },
];
languages.setLanguageConfiguration("sketch", {
  comments: { lineComment: "//", blockComment: ["/*", "*/"] },
  brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
  autoClosingPairs: pairs,
  surroundingPairs: pairs,
});

/** Whether a block comment is open at the end of a line. */
class State implements languages.IState {
  constructor(readonly comment: boolean) {}
  clone() {
    return new State(this.comment);
  }
  equals(other: languages.IState) {
    return other instanceof State && other.comment === this.comment;
  }
}

// The same highlighter as the code blocks, so the two always agree.
languages.setTokensProvider("sketch", {
  getInitialState: () => new State(false),
  tokenize(line, state) {
    const result = tokenizeLine(line, (state as State).comment);
    return {
      tokens: result.tokens.map((t) => ({ startIndex: t.start, scopes: t.kind })),
      endState: new State(result.comment),
    };
  },
});

// ---------- IntelliSense (the work is in assist.ts) ----------

const { CompletionItemKind, CompletionItemInsertTextRule } = languages;
const KINDS: Record<Suggestion["kind"], languages.CompletionItemKind> = {
  keyword: CompletionItemKind.Keyword, type: CompletionItemKind.Struct, class: CompletionItemKind.Class,
  variable: CompletionItemKind.Variable, field: CompletionItemKind.Field, function: CompletionItemKind.Function,
  method: CompletionItemKind.Method, constant: CompletionItemKind.Constant, snippet: CompletionItemKind.Snippet,
};

languages.registerCompletionItemProvider("sketch", {
  triggerCharacters: ["."],
  provideCompletionItems(model, position) {
    const word = model.getWordUntilPosition(position);
    const range = new Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
    return {
      suggestions: completions(model.getValue(), position.lineNumber, position.column).map((s) => ({
        label: s.label,
        kind: KINDS[s.kind],
        insertText: s.insert,
        insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
        detail: s.detail,
        documentation: s.doc,
        range,
      })),
    };
  },
});

languages.registerHoverProvider("sketch", {
  provideHover(model, position) {
    const found = hoverAt(model.getValue(), position.lineNumber, position.column);
    if (!found) return null;
    const code = { value: "```sketch\n" + found.code.join("\n") + "\n```" };
    return {
      range: new Range(position.lineNumber, found.start, position.lineNumber, found.end),
      contents: found.doc ? [code, { value: found.doc }] : [code],
    };
  },
});

languages.registerSignatureHelpProvider("sketch", {
  signatureHelpTriggerCharacters: ["(", ","],
  provideSignatureHelp(model, position) {
    const help = signatureAt(model.getValue(), position.lineNumber, position.column);
    if (!help) return null;
    return {
      value: {
        activeSignature: help.active,
        activeParameter: help.param,
        signatures: help.signatures.map((s) => {
          let from = s.label.indexOf("(");
          return {
            label: s.label,
            documentation: s.doc,
            // Where each parameter is in the label, so equal ones are told apart.
            parameters: s.params.map((p) => {
              const start = s.label.indexOf(p, from);
              from = start + p.length;
              return { label: [start, from] as [number, number] };
            }),
          };
        }),
      },
      dispose() {},
    };
  },
});

languages.registerDefinitionProvider("sketch", {
  provideDefinition(model, position) {
    const at = definitionAt(model.getValue(), position.lineNumber, position.column);
    return at && { uri: model.uri, range: new Range(at.line, at.col, at.line, at.col + at.length) };
  },
});

// ---------- the theme, taken from the site's own colours ----------

function defineTheme(): void {
  const css = getComputedStyle(document.documentElement);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const kinds: Record<Kind, string> = {
    comment: "--muted", keyword: "--keyword", function: "--function", literal: "--string", system: "--tag", plain: "--ink",
  };
  const action = color("--action");
  const surface = color("--surface");
  const edge = color("--edge");
  editor.defineTheme("sketch", {
    base: "vs-dark",
    inherit: true,
    rules: Object.entries(kinds).map(([token, name]) => ({ token, foreground: color(name).slice(1) })),
    colors: {
      "editor.background": surface,
      "editor.foreground": color("--ink"),
      "editorCursor.foreground": action,
      "editor.selectionBackground": action + "55",
      "editor.inactiveSelectionBackground": action + "2e",
      "editor.selectionHighlightBackground": action + "2e",
      "editor.wordHighlightBackground": action + "2e",
      "editor.findMatchBackground": action + "66",
      "editor.findMatchHighlightBackground": action + "33",
      "editor.lineHighlightBackground": "#2a2a2a",
      "editor.lineHighlightBorder": "#2a2a2a",
      "editorLineNumber.foreground": "#808080",
      "editorLineNumber.activeForeground": color("--ink"),
      "editorIndentGuide.background1": edge,
      "editorBracketMatch.background": action + "33",
      "editorBracketMatch.border": action,
      "editorWidget.background": surface,
      "editorWidget.border": edge,
      "editorSuggestWidget.selectedBackground": "#2f4639",
      "editorSuggestWidget.highlightForeground": action,
      "editorSuggestWidget.focusHighlightForeground": action,
      "editorError.foreground": color("--tag"),
      "input.background": color("--canvas"),
      "list.hoverBackground": "#2a2a2a",
      "list.activeSelectionBackground": "#2f4639",
      "list.highlightForeground": action,
      focusBorder: action,
      // Brackets stay plain, as in the code blocks.
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, color("--ink")])),
    },
  });
}

// ---------- the program, shared by every editor ----------

let model: editor.ITextModel | undefined;

function mark(errors: Diagnostic[]): void {
  const text = model!;
  editor.setModelMarkers(text, "sketch", errors.map(({ kind, message, pos }) => {
    const line = Math.min(pos.line, text.getLineCount());
    const end = text.getWordAtPosition({ lineNumber: line, column: pos.col })?.endColumn ?? pos.col + 1;
    return {
      severity: MarkerSeverity.Error,
      message: `${kind} error: ${message}`,
      startLineNumber: line, startColumn: pos.col, endLineNumber: line, endColumn: end,
    };
  }));
}

/** Compiles shortly after typing stops, to underline the errors. */
let pending: ReturnType<typeof setTimeout> | undefined;
function check(): void {
  clearTimeout(pending);
  pending = setTimeout(() => {
    try {
      mark(compile(model!.getValue(), { optimize: false }).diagnostics.items);
    } catch {
      // a fault in the compiler must not stop the typing
    }
  }, 500);
}

function sharedModel(): editor.ITextModel {
  if (model) return model;
  defineTheme();
  const text = editor.createModel(program.source, "sketch");
  model = text;
  text.onDidChangeContent(() => {
    editor.setModelMarkers(text, "sketch", []); // the old errors no longer line up
    program.source = text.getValue();
    check();
  });
  onSourceChange((source) => {
    if (source !== text.getValue()) text.setValue(source);
  });
  check();
  void document.fonts.load('400 14px "Fira Code"').then(() => editor.remeasureFonts());
  return text;
}

// ---------- an editor ----------

// Suggestions, hovers and parameter help are placed against the window. A docked
// panel is transformed, which would shift them, so they live directly in the body.
const popups = document.body.appendChild(document.createElement("div"));
popups.className = "monaco-editor editor-popups";

export type Editor = {
  mark(errors: Diagnostic[]): void;
  show(position: { line: number; col: number }): void;
  /** Colours the places a compiler view is pointing at. */
  highlight(places: Place[]): void;
  focused(): boolean;
  focus(): void;
};

export function createEditor(host: HTMLElement, run?: () => void): Editor {
  const text = sharedModel();
  const instance = editor.create(host, {
    model: text,
    theme: "sketch",
    ariaLabel: "Program",
    automaticLayout: true,
    fontFamily: '"Fira Code", ui-monospace, Consolas, monospace',
    fontSize: 14,
    lineHeight: 24,
    fontLigatures: false,
    tabSize: 2,
    padding: { top: 12, bottom: 12 },
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fixedOverflowWidgets: true,
    overflowWidgetsDomNode: popups,
    wordBasedSuggestions: "off", // the language knows better than a list of words
    bracketPairColorization: { enabled: false }, // would add colours outside the theme
  });
  if (run) {
    instance.addAction({ id: "sketch.run", label: "Run program", keybindings: [KeyMod.CtrlCmd | KeyCode.Enter], run });
  }
  const marks = instance.createDecorationsCollection();

  return {
    mark,
    show({ line, col }) {
      const position = { lineNumber: line, column: col };
      instance.setPosition(position);
      instance.revealPositionInCenter(position);
      instance.focus();
    },
    highlight(places) {
      marks.set(places.flatMap(({ line, col, length }) => {
        if (line > text.getLineCount()) return [];
        const row = { range: new Range(line, 1, line, 1), options: { isWholeLine: true, className: "marked-line" } };
        const word = { range: new Range(line, col, line, col + (length ?? 0)), options: { inlineClassName: "marked-text" } };
        return length ? [row, word] : [row];
      }));
      if (places[0]) instance.revealLineInCenterIfOutsideViewport(places[0].line);
    },
    focused: () => instance.hasTextFocus(),
    focus: () => instance.focus(),
  };
}
