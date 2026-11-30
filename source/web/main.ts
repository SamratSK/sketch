// The page: editor, run controls, canvas, console and the compiler phase tabs.
import { constants, listBuiltins, properties, variables } from "../compiler/builtins/index.ts";
import type { Phase } from "../compiler/dump.ts";
import { EXAMPLES, HERO } from "./examples.ts";
import { highlight } from "./highlight.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";

const CONSOLE_LIMIT = 100_000;
type Tab = Phase | "errors";

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const source = byId<HTMLTextAreaElement>("source");
const paint = byId("paint");
const gutter = byId("gutter");
const stage = byId("stage");
const status = byId("status");
const output = byId<HTMLTextAreaElement>("console");
const runButton = byId<HTMLButtonElement>("run");
const stopButton = byId<HTMLButtonElement>("stop");
const exampleList = byId<HTMLSelectElement>("example");

// ---------- Highlighted code ----------

function colored(code: string): Node[] {
  return highlight(code).map((part) => {
    if (part.kind === "plain") return document.createTextNode(part.text);
    const span = document.createElement("span");
    span.className = part.kind;
    span.textContent = part.text;
    return span;
  });
}

function repaint(): void {
  // The extra line keeps the last line visible when the text ends with a newline.
  paint.replaceChildren(...colored(source.value + "\n "));
  const lines = source.value.split("\n").length;
  gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n") + "\n\n";
  syncScroll();
}

function syncScroll(): void {
  paint.scrollTop = gutter.scrollTop = source.scrollTop;
  paint.scrollLeft = source.scrollLeft;
}

let escaped = false; // Esc then Tab leaves the editor, so keyboard users are never trapped
source.addEventListener("input", repaint);
source.addEventListener("scroll", syncScroll);
source.addEventListener("keydown", (event) => {
  if (event.key === "Tab" && !event.shiftKey && !escaped) {
    event.preventDefault();
    source.setRangeText("  ", source.selectionStart, source.selectionEnd, "end");
    repaint();
  }
  escaped = event.key === "Escape";
});

// ---------- Running ----------

let worker: Worker | undefined;
let canvas: HTMLCanvasElement | undefined;
let phases: Partial<Record<Tab, string>> = {};
let failed = false;
let usesWheel = false;

function setStatus(text: string, isError = false): void {
  status.textContent = text;
  status.classList.toggle("failed", isError);
}

function newCanvas(): HTMLCanvasElement {
  // A canvas can be handed to a worker only once, so every run gets a new one.
  const element = document.createElement("canvas");
  element.width = element.height = 100;
  element.setAttribute("aria-label", "Drawing made by the program");
  element.setAttribute("role", "img");
  element.tabIndex = 0; // so it can receive the keyboard
  listen(element);
  stage.replaceChildren(element);
  return element;
}

/** Sends the mouse and keyboard to the running program. */
function listen(element: HTMLCanvasElement): void {
  const post = (event: Extract<ToWorker, { type: "event" }>["event"]) => {
    if (element === canvas) worker?.postMessage({ type: "event", event } satisfies ToWorker);
  };
  const mouse = (type: "mousemove" | "mousedown" | "mouseup") => (e: PointerEvent) => {
    const box = element.getBoundingClientRect();
    const x = ((e.clientX - box.left) * element.width) / box.width;
    const y = ((e.clientY - box.top) * element.height) / box.height;
    if (type === "mousedown") {
      element.focus({ preventScroll: true });
      element.setPointerCapture(e.pointerId); // keep receiving a drag that leaves the canvas
    }
    post({ type, x, y, button: Math.max(e.button, 0) });
  };
  element.addEventListener("pointermove", mouse("mousemove"));
  element.addEventListener("pointerdown", mouse("mousedown"));
  element.addEventListener("pointerup", mouse("mouseup"));
  element.addEventListener("contextmenu", (e) => e.preventDefault());
  element.addEventListener(
    "wheel",
    (e) => {
      if (!usesWheel || stopButton.disabled) return; // otherwise let the page scroll
      e.preventDefault();
      post({ type: "wheel", amount: Math.sign(e.deltaY) });
    },
    { passive: false },
  );
  for (const type of ["keydown", "keyup"] as const) {
    element.addEventListener(type, (e) => {
      if (e.key === "Tab" || (e.ctrlKey && e.key !== "Control")) return; // leave browser shortcuts alone
      e.preventDefault(); // arrows and space must not scroll the page
      if (!e.repeat || type === "keydown") post({ type, key: e.key });
    });
  }
}

function finished(message: string): void {
  stopButton.disabled = true;
  setStatus(message, failed);
}

function stop(message: string): void {
  worker?.terminate();
  worker = undefined;
  finished(message);
}

let pendingOutput = "";
function print(text: string): void {
  if (!pendingOutput) {
    requestAnimationFrame(() => {
      output.value = (output.value + pendingOutput).slice(-CONSOLE_LIMIT);
      output.scrollTop = output.scrollHeight;
      pendingOutput = "";
    });
  }
  pendingOutput = (pendingOutput + text).slice(-CONSOLE_LIMIT);
}

const savedList = byId("saved");
let savedLinks: string[] = [];

function clearSaved(): void {
  savedLinks.forEach(URL.revokeObjectURL);
  savedLinks = [];
  savedList.replaceChildren();
}

/** Files are listed, not downloaded at once: a sketch may save one per frame. */
function addSaved(name: string, blob: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  savedLinks.push(link.href);
  link.download = name.replace(/[\\/:*?"<>|]/g, "_");
  link.textContent = `Download ${link.download}`;
  const item = document.createElement("li");
  item.append(link);
  savedList.append(item);
}

function run(): void {
  worker?.terminate();
  failed = false;
  output.value = "";
  pendingOutput = "";
  phases = {};
  usesWheel = /\bmouseWheel\s*\(/.test(source.value);
  clearSaved();
  canvas = newCanvas();
  const offscreen = canvas.transferControlToOffscreen();

  worker = new Worker("./worker.js", { type: "module" });
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    switch (message.type) {
      case "compiled":
        phases = { ...message.phases, errors: message.errors };
        if (message.errors) {
          failed = true;
          select("errors");
          setStatus("The program did not compile. See the Errors tab.", true);
        } else {
          if (current === "errors") select("tokens");
          else show();
          setStatus("Running...");
        }
        return;
      case "output":
        return print(message.text);
      case "runtimeError":
        failed = true;
        phases.errors = (phases.errors ?? "") + message.text;
        print(message.text);
        show();
        return;
      case "animating":
      case "waiting": {
        const keys = /\bkey(Pressed|Released|Typed|Code)?\b/.test(source.value) ? " Click the canvas to use the keyboard." : "";
        return setStatus((message.type === "animating" ? "Animating." : "Waiting for input.") + keys + " Press Stop to end.");
      }
      case "saved":
        return addSaved(message.name, message.blob);
      case "cursor":
        if (canvas) canvas.style.cursor = message.name;
        return;
      case "done":
        // The worker stays alive: ending it now would lose a drawing the browser has not shown yet.
        return finished(failed ? (phases.asm ? "Stopped by a runtime error." : "The program did not compile. See the Errors tab.") : "Finished.");
    }
  };
  worker.onerror = (event) => {
    failed = true;
    print(`could not run: ${event.message}\n`);
    stop("The compiler could not start.");
  };

  const message: ToWorker = {
    type: "run",
    source: source.value,
    input: byId<HTMLTextAreaElement>("input").value,
    optimize: byId<HTMLInputElement>("optimize").checked,
    canvas: offscreen,
    screen: { width: window.screen.width, height: window.screen.height },
    files: [...(byId<HTMLInputElement>("files").files ?? [])],
  };
  worker.postMessage(message, [offscreen]);
  stopButton.disabled = false;
  setStatus("Compiling...");
}

runButton.addEventListener("click", run);
stopButton.addEventListener("click", () => stop("Stopped."));
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    run();
  }
});

byId("save").addEventListener("click", () => {
  if (!canvas) return setStatus("Run a program first, then save its drawing.");
  // The shown canvas belongs to the worker, so copy it before saving.
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext("2d")!.drawImage(canvas, 0, 0);
  copy.toBlob((blob) => {
    if (!blob) return setStatus("The drawing could not be saved.", true);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "sketch.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
});

// ---------- Phase tabs ----------

const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const panel = byId("tabpanel");
let current: Tab = "tokens";

function show(): void {
  const view = byId("phase");
  const compare = current === "optimized";
  byId("before").hidden = !compare;
  byId("phase-caption").hidden = !compare;
  const empty = current === "errors" ? "No errors." : "Run a program to see this phase.";
  const text = phases[current];
  view.textContent = text || (phases.errors && current !== "errors" ? "Not reached: fix the errors first." : empty);
  view.classList.toggle("errors", current === "errors" && Boolean(text));
  if (compare) byId("phase-before").textContent = phases.tac || empty;
}

function select(tab: Tab): void {
  current = tab;
  for (const button of tabs) {
    const selected = button.dataset.tab === tab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    if (selected) panel.setAttribute("aria-labelledby", button.id);
  }
  show();
}

tabs.forEach((button, index) => {
  button.setAttribute("aria-controls", "tabpanel");
  button.addEventListener("click", () => select(button.dataset.tab as Tab));
  button.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = tabs[(index + step + tabs.length) % tabs.length]!;
    select(next.dataset.tab as Tab);
    next.focus();
  });
});
for (const link of document.querySelectorAll<HTMLAnchorElement>("[data-open]")) {
  link.addEventListener("click", () => select(link.dataset.open as Tab));
}

// ---------- Examples ----------

function load(index: number): void {
  stop("Ready.");
  source.value = EXAMPLES[index]!.source;
  exampleList.value = String(index);
  source.scrollTop = source.scrollLeft = 0;
  repaint();
}

const footerExamples = document.querySelector("#footer-examples ul")!;
EXAMPLES.forEach((example, index) => {
  exampleList.add(new Option(example.name, String(index)));
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = "#playground";
  link.textContent = example.name;
  link.addEventListener("click", () => load(index));
  item.append(link);
  footerExamples.append(item);
});
exampleList.addEventListener("change", () => load(Number(exampleList.value)));

// ---------- Hero and reference ----------

byId("hero-code").append(
  ...HERO.trim().split("\n").flatMap((line, i) => {
    const number = document.createElement("span");
    number.className = "line-number";
    number.textContent = String(i + 1);
    return [number, ...colored(line + "\n")];
  }),
);

function codeBlock(body: string): HTMLElement {
  const pre = document.createElement("pre");
  pre.tabIndex = 0;
  pre.append(...colored(body));
  return pre;
}

function section(title: string, body: string): HTMLElement {
  const block = document.createElement("div");
  const heading = document.createElement("h3");
  heading.textContent = title;
  block.append(heading, codeBlock(body));
  return block;
}

/** A list that opens on demand: there are several hundred built-ins. */
function folded(title: string, lines: string[]): HTMLElement {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = `${title} (${lines.length})`;
  details.append(summary, codeBlock(lines.join("\n")));
  return details;
}

const signature = (b: ReturnType<typeof listBuiltins>[number]) => {
  const method = b.name.includes(".");
  const params = b.params.slice(method ? 1 : 0).join(", ");
  const name = method ? `${b.params[0]}  .${b.name.split(".")[1]}` : b.name;
  return `${name}(${params})${b.result === "void" ? "" : ` // ${b.result}`}`;
};

byId("language").append(
  section("Program shape", `// either plain statements\nint a = 1;\nprintln(a);\n\n// or functions\nvoid setup() { size(200, 200); }\nvoid draw() { }\nvoid mousePressed() { }`),
  section("Types and values", `boolean byte char color\nint float double String\nint[] a = new int[5];\nfloat[][] g = {{1, 2}, {3}};\nArrayList<Ball> balls;\nHashMap<String, Integer> ages;\nPVector PImage PGraphics PFont`),
  section("Statements", `a += 2; a++;\nif (a > b) { } else { }\nwhile (a > 0) { }\nfor (int i = 0; i < 9; i++) { }\nfor (int v : list) { }\nswitch (a) { case 1: break; }\nreturn a > 0 ? 1 : -1;`),
  section("Classes", `class Ball extends Shape {\n  float x = 0;\n  Ball(float x) { super(); this.x = x; }\n  void show() { circle(x, 0, 9); }\n}\nBall b = new Ball(5);\nb.show();`),
);

const grouped = new Map<string, string[]>();
for (const b of listBuiltins()) {
  if (b.name.startsWith("PGraphics.")) continue; // the drawing functions again
  const name = b.group ?? "Other";
  grouped.set(name, [...(grouped.get(name) ?? []), signature(b)]);
}
byId("builtins").append(
  ...[...grouped].map(([name, lines]) => folded(name, lines)),
  folded("Values the system provides", [
    ...[...variables.values()].map((v) => `${v.name} // ${v.result}`),
    ...[...properties.values()].map((p) => `${p.name.replace(".", "  .")} // ${p.result}`),
  ]),
  folded("Constants", [...constants.keys()]),
  folded("Graphics buffers", ["PGraphics  .anyDrawingFunction(...) // draw into createGraphics()", "PGraphics  .beginDraw()", "PGraphics  .endDraw()"]),
);

load(0);
select("tokens");
