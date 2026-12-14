// One drawing for each compiler stage: chips, cards and trees.
import { type CodeProgram, type OpCode, operandText } from "../compiler/codegen/code.ts";
import { type Diagnostic, sourceLines } from "../compiler/shared/diagnostics.ts";
import type { Compilation } from "../compiler/pipeline.ts";
import { formatInstr, type Instr, type TacProgram } from "../compiler/tac/tac.ts";
import type { Token } from "../compiler/lexer/token.ts";
import { colored, el } from "./dom.ts";
import { astTree, diffLines, instructionWords, tokenKind, tokenLength, type TreeNode, usesOf } from "./phases.ts";
import type { Follow } from "./follow.ts";

const LIMIT = 3000; // items of one kind drawn at once; the text view has the rest

/** What a view is made of; `false` is a part that is not needed. */
export type Parts = (Node | false)[];

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const tag = (kind: string, text: string) => el("span", { class: `tag k-${kind}` }, text);
const cut = (shown: number, total: number) =>
  total > shown && el("p", { class: "help" }, `Showing the first ${shown} of ${total}. The text view has all of them.`);

/** Chips that dim everything in `target` except one kind. */
function filters(label: string, target: HTMLElement): HTMLElement {
  const kinds = new Map<string, number>();
  const items = [...target.querySelectorAll<HTMLElement>("[data-kind]")];
  for (const item of items) kinds.set(item.dataset.kind!, (kinds.get(item.dataset.kind!) ?? 0) + 1);

  const bar = el("div", { class: "filters", role: "group", "aria-label": label });
  const chip = (kind: string, text: string, total: number) => {
    const button = el(
      "button",
      { type: "button", class: `chip k-${kind || "all"}`, "aria-pressed": String(kind === "") },
      text,
      el("span", { class: "number" }, String(total)),
    );
    button.addEventListener("click", () => {
      for (const other of bar.children) other.setAttribute("aria-pressed", String(other === button));
      for (const item of items) item.classList.toggle("dim", kind !== "" && item.dataset.kind !== kind);
    });
    return button;
  };
  bar.append(chip("", "all", items.length), ...[...kinds].map(([kind, total]) => chip(kind, kind, total)));
  return bar;
}

/** Clicking a name lights up every place it appears in the same card. */
function followWords(card: HTMLElement): void {
  card.addEventListener("click", (event) => {
    const word = (event.target as Element).closest<HTMLElement>("[data-word]")?.dataset.word;
    if (word === undefined) return;
    const next = card.dataset.following === word ? "" : word;
    card.dataset.following = next;
    for (const item of card.querySelectorAll<HTMLElement>("[data-word]")) {
      const followed = item.dataset.word === next;
      item.setAttribute("aria-pressed", String(followed));
    }
    for (const row of card.querySelectorAll("li")) {
      row.classList.toggle("followed", !!row.querySelector('[data-word][aria-pressed="true"]'));
    }
  });
}

const word = (text: string, key: string, kind: string) =>
  el("button", { type: "button", class: `word w-${kind}`, "data-word": key, "aria-pressed": "false" }, text);

function card(title: string, note: string, open: boolean, ...body: (Node | false)[]): HTMLDetailsElement {
  return el(
    "details",
    { class: "card", open },
    el("summary", {}, el("code", {}, title), el("span", { class: "note" }, note)),
    ...body,
  );
}

// ---------- tokens ----------

const tokenText = (t: Token) =>
  t.type === "stringLit" ? JSON.stringify(t.text) : t.type === "charLit" ? `'${t.text}'` : t.text;

export function tokensView({ tokens }: Compilation, follow: Follow): Parts {
  const all = tokens.filter((t) => t.type !== "eof");
  const detail = el("p", { class: "detail" }, "Point at a token to find it in the editor. Click to keep it marked.");
  const lines = new Map<number, HTMLElement>();
  for (const token of all.slice(0, LIMIT)) {
    let chips = lines.get(token.pos.line);
    if (!chips) lines.set(token.pos.line, (chips = el("div", { class: "chips" })));
    const kind = tokenKind(token);
    const chip = el("button", { type: "button", class: `chip k-${kind}`, "data-kind": kind }, tokenText(token));
    follow(chip, [{ ...token.pos, length: tokenLength(token) }], () => {
      detail.replaceChildren(
        tag(kind, kind),
        el("code", {}, tokenText(token)),
        `type ${token.type}, line ${token.pos.line}, column ${token.pos.col}`,
      );
    });
    chips.append(chip);
  }
  const list = el(
    "ol",
    { class: "token-lines" },
    ...[...lines].map(([line, chips]) => el("li", {}, el("span", { class: "line-number" }, String(line)), chips)),
  );
  return [filters("Kinds of token", list), detail, list, cut(LIMIT, all.length)];
}

// ---------- syntax tree ----------

const TREE_KINDS: Record<string, string> = Object.fromEntries(
  Object.entries({
    declaration: "VarDecl Function Method StaticMethod Constructor Class",
    statement: "If While For ForEach Switch Case Return Break Continue Block Assign",
    part: "Program Condition Then Else Body Init Update In Default",
    literal: "IntLit FloatLit BoolLit ColorLit CharLit StringLit Null",
  }).flatMap(([group, names]) => names.split(" ").map((name) => [name, group])),
);

export function treeView({ ast, tokens }: Compilation, follow: Follow): Parts {
  const lengths = new Map(tokens.map((t) => [`${t.pos.line}:${t.pos.col}`, tokenLength(t)]));
  let drawn = 0;
  let total = 0;

  function node(n: TreeNode, depth: number): HTMLLIElement | false {
    total++;
    if (drawn >= LIMIT) {
      n.children.forEach((c) => node(c, depth + 1));
      return false;
    }
    drawn++;
    const space = n.label.indexOf(" ");
    const kind = space < 0 ? n.label : n.label.slice(0, space);
    const label = [tag(TREE_KINDS[kind] ?? "expression", kind), space >= 0 && el("code", {}, n.label.slice(space + 1))];
    const inner = n.children.map((c) => node(c, depth + 1)).filter((c) => c !== false);
    const head = inner.length
      ? el("summary", { class: "node" }, ...label)
      : el("button", { type: "button", class: "node" }, ...label);
    if (n.pos) follow(head, [{ ...n.pos, length: lengths.get(`${n.pos.line}:${n.pos.col}`) }]);
    return el("li", {}, inner.length ? el("details", { open: depth < 3 }, head, el("ul", {}, ...inner)) : head);
  }

  const root = node(astTree(ast), 0) as HTMLLIElement;
  const tree = el("ul", { class: "tree" }, root);
  const openAll = (open: boolean) => () => {
    for (const details of tree.querySelectorAll("details")) details.open = open || details.parentElement === root;
  };
  const toolbar = el(
    "div",
    { class: "filters" },
    el("button", { type: "button", class: "chip", onclick: openAll(true) }, "Expand all"),
    el("button", { type: "button", class: "chip", onclick: openAll(false) }, "Collapse all"),
  );
  return [toolbar, tree, cut(drawn, total)];
}

// ---------- symbol table ----------

export function symbolsView({ checked }: Compilation, follow: Follow): Parts {
  const own = checked!.symbols.all.filter((s) => !s.library);
  if (own.length === 0) return [el("p", { class: "empty" }, "This program declares no variables.")];
  const scopes = new Map<number, typeof own>();
  for (const symbol of own.slice(0, LIMIT)) {
    const list = scopes.get(symbol.scopeId) ?? [];
    scopes.set(symbol.scopeId, list);
    list.push(symbol);
  }

  const cards = el("div", { class: "cards" }, ...[...scopes.values()].map((symbols) => {
    const rows = symbols.map((s) => {
      const uses = usesOf(checked!, s);
      const storage = s.global ? "global" : "local";
      const row = el(
        "tr",
        { "data-kind": storage },
        el("td", {}, el("button", { type: "button", class: "word w-name" }, s.name)),
        el("td", {}, tag("type", (s.final ? "final " : "") + s.type)),
        el("td", {}, `${storage} ${s.slot}`),
        el("td", {}, String(s.pos.line)),
        el("td", {}, String(uses.length)),
      );
      follow(row, [s.pos, ...uses.map((u) => ({ ...u, length: s.name.length }))]);
      return row;
    });
    const head = el("tr", {}, ...["Name", "Type", "Slot", "Line", "Uses"].map((h) => el("th", { scope: "col" }, h)));
    return card(
      symbols[0]!.path,
      `depth ${symbols[0]!.depth}, ${count(symbols.length, "symbol")}`,
      true,
      el("div", { class: "scroll" }, el("table", {}, el("thead", {}, head), el("tbody", {}, ...rows))),
    );
  }));
  return [
    filters("Storage", cards),
    el("p", { class: "help" }, "Point at a symbol to see where the editor declares and uses it."),
    cards,
    cut(LIMIT, own.length) || el("span"),
  ];
}

// ---------- three-address code ----------

const TAC_KINDS: Record<Instr["kind"], string> = {
  copy: "copy", bin: "math", un: "math", label: "label", jump: "jump", ifFalse: "jump", ret: "return",
  param: "call", call: "call", invoke: "call", virtual: "call",
  aload: "memory", astore: "memory", newarray: "memory", arraylit: "memory", getfield: "memory", putfield: "memory",
  new: "memory",
};

const ownFunctions = (tac: TacProgram) => tac.functions.filter((f) => !f.library);

function instruction(text: string): HTMLElement {
  return el("code", {}, ...instructionWords(text).map((w) =>
    w.kind === "temp" || w.kind === "name" || w.kind === "label"
      ? word(w.text, w.text, w.kind)
      : el("span", { class: `w-${w.kind}` }, w.text),
  ));
}

export function tacView({ tac }: Compilation): Parts {
  const cards = el("div", { class: "cards" }, ...ownFunctions(tac!).map((f) => {
    const rows = f.code.slice(0, LIMIT).map((i, n) =>
      el(
        "li",
        { "data-kind": TAC_KINDS[i.kind] },
        el("span", { class: "line-number" }, String(n + 1)),
        tag(TAC_KINDS[i.kind], TAC_KINDS[i.kind]),
        instruction(formatInstr(i)),
      ),
    );
    const temporaries = `${f.temps} ${f.temps === 1 ? "temporary" : "temporaries"}`;
    const note = `${count(f.code.length, "instruction")}, ${temporaries}`;
    const element = card(f.name, note, true, el("ol", { class: "rows" }, ...rows), cut(LIMIT, f.code.length));
    followWords(element);
    return element;
  }));
  return [
    filters("Kinds of instruction", cards),
    el("p", { class: "help" }, "Click a temporary, variable or label to follow it through its function."),
    cards,
  ];
}

// ---------- optimization ----------

export function optimizationView({ tac }: Compilation, after: TacProgram): Parts {
  const total = (p: TacProgram) => ownFunctions(p).reduce((n, f) => n + f.code.length, 0);
  const [was, is] = [total(tac!), total(after)];
  const summary = el(
    "p",
    { class: "totals" },
    tag("part", `${was} instructions before`),
    tag("declaration", `${is} after`),
    tag(was > is ? "removed" : "part", was > is ? `${was - is} fewer` : "same number"),
  );
  const cards = ownFunctions(tac!).map((f) => {
    const old = f.code.map(formatInstr);
    const better = after.functions.find((g) => g.name === f.name)!.code.map(formatInstr);
    const marks = diffLines(old, better);
    const changed = [...marks.before, ...marks.after].some((m) => m !== "same");
    const column = (title: string, lines: string[], mark: string[]) =>
      el(
        "div",
        {},
        el("h3", {}, title),
        el("ol", { class: "rows" }, ...lines.slice(0, LIMIT).map((line, n) =>
          el(
            "li",
            { class: mark[n] },
            el("span", { class: "sign" }, mark[n] === "removed" ? "−" : mark[n] === "added" ? "+" : ""),
            instruction(line),
          ),
        )),
      );
    const element = card(
      f.name,
      changed ? `${old.length} → ${better.length} instructions` : "unchanged",
      changed,
      el("div", { class: "compare" }, column("Before", old, marks.before), column("After", better, marks.after)),
    );
    followWords(element);
    return element;
  });
  return [
    summary,
    el("p", { class: "help" }, "Lines marked − were removed or rewritten. Lines marked + replaced them."),
    el("div", { class: "cards" }, ...cards),
  ];
}

// ---------- target code ----------

const OP_KINDS: Record<OpCode, string> = {
  PUSH: "stack", POP: "stack", LOAD: "variable", STORE: "variable", GLOAD: "variable", GSTORE: "variable",
  ALU: "math", JMP: "jump", JZ: "jump", CALLB: "call", CALL: "call", CALLV: "call", RET: "return", RETV: "return",
  ALOAD: "memory", ASTORE: "memory", NEWARR: "memory", ARRLIT: "memory", GETF: "memory", PUTF: "memory", NEW: "memory",
};

const address = (n: number) => String(n).padStart(4, "0");

export function targetView({ code }: Compilation): Parts {
  const { functions, globals }: CodeProgram = code!;
  const cardsByIndex = new Map<number, HTMLDetailsElement>();

  /** Scrolls to an instruction or function and lights it up for a moment. */
  function goTo(element: Element | undefined): void {
    element?.scrollIntoView({ block: "nearest" });
    element?.classList.add("arrived");
    setTimeout(() => element?.classList.remove("arrived"), 1200);
  }

  const cards = el("div", { class: "cards" }, ...functions.flatMap((f, index) => {
    if (f.library) return [];
    const rows: HTMLLIElement[] = f.code.slice(0, LIMIT).map((i, n) => {
      let operand: Node = el("span", { class: "w-constant" }, operandText(i));
      if (i.code === "JMP" || i.code === "JZ") {
        operand = el("button", { type: "button", class: "word w-label", onclick: () => goTo(rows[i.arg!]) }, `→ ${address(i.arg!)}`);
      } else if (i.code === "CALL" && !functions[i.arg!]!.library) {
        const name = `→ ${functions[i.arg!]!.name} (${count(i.argc ?? 0, "argument")})`;
        operand = el("button", { type: "button", class: "word w-label", onclick: () => {
          const target = cardsByIndex.get(i.arg!)!;
          target.open = true;
          goTo(target);
        } }, name);
      } else if (i.code === "LOAD" || i.code === "STORE") operand = word(`slot ${i.arg}`, `local ${i.arg}`, "name");
      else if (i.code === "GLOAD" || i.code === "GSTORE") operand = word(`global ${i.arg}`, `global ${i.arg}`, "name");
      return el(
        "li",
        { "data-kind": OP_KINDS[i.code] },
        el("span", { class: "line-number" }, address(n)),
        tag(OP_KINDS[i.code], i.code),
        el("code", {}, operand),
        i.comment ? el("span", { class: "note" }, i.comment) : false,
      );
    });
    const element = card(f.name, `frame of ${f.size}, ${count(f.code.length, "instruction")}`, true,
      el("ol", { class: "rows" }, ...rows), cut(LIMIT, f.code.length));
    followWords(element);
    cardsByIndex.set(index, element);
    return [element];
  }));
  return [
    filters("Kinds of instruction", cards),
    el("p", { class: "help" }, `${count(globals.length, "global slot")}. Click a slot to follow it, or a jump to go to its target.`),
    cards,
  ];
}

// ---------- errors ----------

export function errorsView(
  errors: Diagnostic[],
  source: string,
  follow: Follow,
  goTo: (position: Diagnostic["pos"]) => void,
): Parts {
  if (errors.length === 0) return [el("p", { class: "empty" }, "No errors. Every stage ran.")];
  const lines = sourceLines(source);
  return [el("ul", { class: "errors" }, ...errors.map((d) => {
    const line = lines[d.pos.line - 1] ?? "";
    const item = el(
      "li",
      { class: "card" },
      el("p", {}, tag("removed", `${d.kind} error`), el("strong", {}, d.message)),
      el("pre", {}, ...colored(line), "\n" + line.slice(0, d.pos.col - 1).replace(/[^\t]/g, " "), el("span", { class: "caret" }, "^")),
      el("button", { type: "button", class: "link", onclick: () => goTo(d.pos) },
        `Go to line ${d.pos.line}, column ${d.pos.col}`),
    );
    follow(item, [{ ...d.pos, length: 1 }]);
    return item;
  }))];
}
