// The compiler page: a workspace with the editor beside one panel per stage.
// Each panel shows what its stage made from the program, drawn as chips, cards
// and trees, or as the same text the command line prints.
import { astLines } from "../compiler/parser/ast-printer.ts";
import type { Diagnostic } from "../compiler/shared/diagnostics.ts";
import { dumps, type Phase } from "../compiler/dump.ts";
import { optimize } from "../compiler/optimizer/optimizer.ts";
import { type Compilation, compile } from "../compiler/pipeline.ts";
import type { TacProgram } from "../compiler/tac/tac.ts";
import { byId, el } from "./dom.ts";
import type { Editor } from "./editor.ts";
import { follower } from "./follow.ts";
import { exampleMenu, openEditor } from "./playground.ts";
import { onSourceChange, program } from "./program.ts";
import { type Stage, STAGES } from "./router.ts";
import { errorsView, optimizationView, type Parts, symbolsView, tacView, targetView, tokensView, treeView } from "./stage-views.ts";
import { createWorkspace, type Workspace } from "./workspace.ts";

const ABOUT: Record<Stage, { title: string; text: string; phase?: Phase }> = {
  tokens: { title: "Tokens", text: "The lexer cuts the text into words and symbols.", phase: "tokens" },
  ast: { title: "Syntax tree", text: "The parser arranges the tokens into a tree that shows what belongs to what.", phase: "ast" },
  symbols: { title: "Symbols", text: "Semantic analysis checks names and types, and records every variable in the symbol table.", phase: "symbols" },
  tac: { title: "TAC", text: "Three-address code: the tree becomes simple instructions with at most one operation each.", phase: "tac" },
  optimization: { title: "Optimization", text: "The optimizer removes work the program does not need.", phase: "optimized" },
  target: { title: "Target code", text: "Instructions for the stack machine that runs the program.", phase: "asm" },
  errors: { title: "Errors", text: "Everything that stopped the program, with the line it came from." },
};

type Result = { source: string; optimized: boolean; compilation: Compilation; after?: TacProgram };
let result: Result | undefined;

function build(): Result {
  const { source, optimize: on } = program;
  if (result?.source !== source || result.optimized !== on) {
    const compilation = compile(source, { optimize: on });
    // The optimization stage compares both forms, even with the switch off.
    const after = compilation.tac && (on ? compilation.optimized : optimize(compilation.tac));
    result = { source, optimized: on, compilation, after };
  }
  return result;
}

/** How much a stage produced, or undefined if it was not reached. */
function sizes({ compilation: c, after }: Result, errors: number): Record<Stage, number | undefined> {
  const instructions = (p?: TacProgram) =>
    p?.functions.filter((f) => !f.library).reduce((n, f) => n + f.code.length, 0);
  return {
    tokens: c.tokens.length - 1,
    ast: astLines(c.ast).length - 1,
    symbols: c.checked?.symbols.all.filter((s) => !s.library).length,
    tac: instructions(c.tac),
    optimization: instructions(after),
    target: c.code?.functions.filter((f) => !f.library).reduce((n, f) => n + f.code.length, 0),
    errors,
  };
}

// ---------- Visual or text ----------

const SAVED = "stage-view";
const switches = [...document.querySelectorAll<HTMLInputElement>('input[name="view"]')];
const saved = (() => {
  try {
    return localStorage.getItem(SAVED);
  } catch {
    return null; // storage is turned off
  }
})();
let asText = saved === "text";
for (const input of switches) {
  input.checked = (input.value === "text") === asText;
  input.addEventListener("change", () => {
    asText = input.value === "text";
    try {
      localStorage.setItem(SAVED, input.value);
    } catch {
      // the choice then lasts until the page is closed
    }
    refresh();
  });
}

const runtimeText = (errors: Diagnostic[]) =>
  errors.filter((d) => d.kind === "runtime")
    .map((d) => `runtime error at ${d.pos.line}:${d.pos.col}: ${d.message}\n`).join("");

function textView(stage: Stage, c: Compilation, after: TacProgram | undefined, errors: Diagnostic[]): Node {
  const block = (text: string, caption?: string) =>
    el("figure", { class: "code-block" }, caption && el("figcaption", {}, caption), el("pre", { tabindex: 0 }, text));
  if (stage === "errors") {
    return block(errors.length ? c.diagnostics.render(program.source) + runtimeText(errors) : "No errors.");
  }
  const phases = dumps({ ...c, optimized: after });
  if (stage === "optimization") {
    return el("div", { class: "compare" }, block(phases.tac, "Before optimization"), block(phases.optimized, "After optimization"));
  }
  return block(phases[ABOUT[stage].phase!]);
}

// ---------- The panels ----------

const page = byId("page-compiler");
const optimizeBox = byId<HTMLInputElement>("compiler-optimize");

const panels = new Map(STAGES.map((id) => [id, {
  element: el("div", { class: "panel stage-panel", "data-stage": id }),
  drawn: "", // what the panel was last drawn from
}]));

let workspace: Workspace | undefined;
let code: Editor | undefined;

function draw(stage: Stage, built: Result, errors: Diagnostic[], reached: boolean): void {
  const panel = panels.get(stage)!;
  const key = JSON.stringify([built.source, built.optimized, asText, errors]);
  if (panel.drawn === key) return;
  panel.drawn = key;

  const note = !program.optimize && stage === "target" ? " Optimize is off, so this comes from the unoptimized code." : "";
  const about = el("p", { class: "about" }, ABOUT[stage].text + note);
  const show = (...parts: Parts) => panel.element.replaceChildren(about, ...parts.filter((p) => p !== false));
  const { compilation: c, after, source } = built;
  if (!reached) {
    return show(el("p", { class: "empty" }, "Not reached: fix the errors first. ", el("a", { href: "compiler/errors" }, "See the errors")));
  }
  if (asText) return show(textView(stage, c, after, errors));

  const follow = follower((places) => code?.highlight(places));
  show(...(
    stage === "tokens" ? tokensView(c, follow)
    : stage === "ast" ? treeView(c, follow)
    : stage === "symbols" ? symbolsView(c, follow)
    : stage === "tac" ? tacView(c)
    : stage === "optimization" ? optimizationView(c, after!)
    : stage === "target" ? targetView(c)
    : errorsView(errors, source, follow, (position) => code?.show(position))
  ));
}

/** Brings the tabs and the panels in view up to date with the program. */
function refresh(): void {
  if (!workspace || page.hidden) return;
  let built: Result;
  try {
    built = build();
  } catch (error) {
    const message = `The compiler failed: ${error instanceof Error ? error.message : error}`;
    for (const panel of panels.values()) {
      panel.drawn = "";
      panel.element.replaceChildren(el("p", { class: "empty" }, message));
    }
    return;
  }
  const errors = [...built.compilation.diagnostics.items];
  if (program.runtime?.source === built.source) errors.push(program.runtime.diagnostic);

  const totals = sizes(built, errors.length);
  for (const id of STAGES) {
    workspace.badge(id, String(totals[id] ?? "–"), id === "errors" && errors.length > 0);
    if (workspace.isVisible(id)) draw(id, built, errors, totals[id] !== undefined);
  }
}

let waiting: ReturnType<typeof setTimeout> | undefined;
function soon(delay: number): void {
  clearTimeout(waiting);
  waiting = setTimeout(refresh, delay);
}

export function showStage(stage: Stage, onStage: (stage: Stage) => void): void {
  optimizeBox.checked = program.optimize;
  if (!workspace) {
    const editorHost = byId("compiler-editor"); // found before the panel moves
    let ready = false;
    workspace = createWorkspace(byId("compiler-dock"), {
      name: "compiler",
      panels: [
        { id: "code", title: "Program", element: byId("panel-compiler-code") },
        ...STAGES.map((id) => ({ id, title: ABOUT[id].title, element: panels.get(id)!.element })),
      ],
      arrange: (narrow) => ({
        code: {},
        tokens: narrow ? { by: "code", side: "below", height: 0.6 } : { by: "code", side: "right", width: 0.58 },
        ...Object.fromEntries(STAGES.slice(1).map((id) => [id, { by: "tokens", side: "within" as const }])),
      }),
      // Panels become visible one at a time while the layout is built.
      visible: (_, visible) => visible && soon(0),
      active: (id) => ready && STAGES.includes(id as Stage) && onStage(id as Stage),
    });
    void openEditor(editorHost).then((editor) => (code = editor));
    workspace.show(stage);
    ready = true;
  } else workspace.show(stage);
  refresh();
}

export const resetCompiler = () => workspace?.reset();

exampleMenu(byId<HTMLSelectElement>("compiler-example"));
optimizeBox.addEventListener("change", () => {
  program.optimize = optimizeBox.checked;
  refresh();
});
onSourceChange(() => {
  code?.highlight([]); // the marks belong to the old text
  soon(400); // after the typing pauses
});
