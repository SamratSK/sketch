// The playground: a workspace with the editor, canvas, console, input and files.
import { type Diagnostic, renderDiagnostic, sourceLines } from "../compiler/shared/diagnostics.ts";
import { byId, el } from "./dom.ts";
import type { Editor } from "./editor.ts";
import { EXAMPLES } from "./examples.ts";
import { onSourceChange, program } from "./program.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";
import { createWorkspace, type Workspace } from "./workspace.ts";

const CONSOLE_LIMIT = 100_000;

const stage = byId("stage");
const status = byId("status");
const inspect = byId<HTMLAnchorElement>("inspect");
const output = byId<HTMLTextAreaElement>("console");
const runButton = byId<HTMLButtonElement>("run");
const stopButton = byId<HTMLButtonElement>("stop");
const optimize = byId<HTMLInputElement>("optimize");

// ---------- The workspace and its editor ----------

/** Loads the editor into `host`; undefined, with a message, if it cannot. */
export async function openEditor(host: HTMLElement, run?: () => void): Promise<Editor | undefined> {
  try {
    const { createEditor } = await import("./editor.ts");
    host.replaceChildren();
    return createEditor(host, run);
  } catch (error) {
    console.error(error);
    host.replaceChildren(el("p", { class: "loading" }, "The editor could not be loaded. Reload the page to try again."));
    return undefined;
  }
}

let workspace: Workspace | undefined;
let code: Editor | undefined;
let errors: Diagnostic[] = []; // of the last run, shown in the editor

const panel = (id: string, title: string) => ({ id, title, element: byId(`panel-${id}`) });

/** Called whenever the playground is shown: it is built the first time. */
export function openPlayground(): void {
  optimize.checked = program.optimize;
  if (workspace) return;
  const panels = [
    panel("code", "Program"), panel("canvas", "Canvas"), panel("console", "Console"),
    panel("input", "Input"), panel("files", "Files"),
  ];
  const editorHost = byId("editor"); // found before the panel moves
  workspace = createWorkspace(byId("playground-dock"), {
    name: "playground",
    panels,
    arrange: (narrow) => ({
      code: {},
      canvas: narrow ? { by: "code", side: "below", height: 0.55 } : { by: "code", side: "right", width: 0.45 },
      console: narrow ? { by: "canvas", side: "within" } : { by: "canvas", side: "below", height: 0.38 },
      input: { by: "console", side: "within" },
      files: { by: "console", side: "within" },
    }),
  });
  void openEditor(editorHost, run).then((editor) => {
    code = editor;
    code?.mark(errors);
  });
}

export const resetPlayground = () => workspace?.reset();

export function loadExample(id: string): void {
  const example = EXAMPLES.find((e) => e.id === id);
  if (!example) return;
  stop("Ready.");
  errors = [];
  program.source = example.source;
}

/** Fills a menu of examples and keeps it showing what the program now is. */
export function exampleMenu(select: HTMLSelectElement): void {
  const edited = new Option("Your edited program", "");
  edited.disabled = true;
  select.add(edited);
  for (const example of EXAMPLES) select.add(new Option(example.name, example.id));
  const show = () => (select.value = EXAMPLES.find((e) => e.source === program.source)?.id ?? "");
  select.addEventListener("change", () => loadExample(select.value));
  onSourceChange(show);
  show();
}

// ---------- Running ----------

let worker: Worker | undefined;
let canvas: HTMLCanvasElement | undefined;
let failed = false;
let compiled = false;
let usesWheel = false;

function setStatus(text: string, isError = false): void {
  status.textContent = text;
  status.classList.toggle("failed", isError);
}

function newCanvas(): HTMLCanvasElement {
  // A canvas can be handed to a worker only once, so every run gets a new one.
  const element = el("canvas", {
    "aria-label": "Drawing made by the program",
    role: "img",
    tabindex: 0, // so it can receive the keyboard
  });
  element.width = element.height = 100;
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
      if (!usesWheel || stopButton.disabled) return; // otherwise let the panel scroll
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
  const href = URL.createObjectURL(blob);
  savedLinks.push(href);
  const safe = name.replace(/[\\/:*?"<>|]/g, "_");
  savedList.append(el("li", {}, el("a", { href, download: safe }, `Download ${safe}`)));
}

/** Brings a panel forward without taking the keyboard from the editor. */
function reveal(id: string): void {
  const typing = code?.focused();
  workspace?.show(id);
  if (typing) code!.focus();
}

function run(): void {
  worker?.terminate();
  failed = compiled = false;
  errors = [];
  code?.mark(errors);
  output.value = "";
  pendingOutput = "";
  program.runtime = undefined;
  inspect.setAttribute("href", "compiler/tokens");
  const source = program.source;
  usesWheel = /\bmouseWheel\s*\(/.test(source);
  clearSaved();
  canvas = newCanvas();
  const offscreen = canvas.transferControlToOffscreen();
  reveal("canvas");

  function showErrors(found: Diagnostic[]): void {
    errors = found;
    if (program.source === source) code?.mark(errors);
    inspect.setAttribute("href", "compiler/errors");
    reveal("console");
  }

  worker = new Worker("./worker.js", { type: "module" });
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    switch (message.type) {
      case "compiled":
        compiled = message.diagnostics.length === 0;
        if (compiled) return setStatus("Running...");
        failed = true;
        print(message.diagnostics.map((d) => renderDiagnostic(d, sourceLines(source))).join(""));
        return showErrors(message.diagnostics);
      case "output":
        return print(message.text);
      case "runtimeError":
        failed = true;
        print(message.text);
        if (message.diagnostic) {
          program.runtime = { source, diagnostic: message.diagnostic };
          showErrors([message.diagnostic]);
        }
        return;
      case "animating":
      case "waiting": {
        const keys = /\bkey(Pressed|Released|Typed|Code)?\b/.test(source) ? " Click the canvas to use the keyboard." : "";
        return setStatus((message.type === "animating" ? "Animating." : "Waiting for input.") + keys + " Press Stop to end.");
      }
      case "saved":
        return addSaved(message.name, message.blob);
      case "cursor":
        if (canvas) canvas.style.cursor = message.name;
        return;
      case "done":
        // The worker stays alive: ending it now would lose a drawing the browser has not shown yet.
        if (!failed) return finished("Finished.");
        return finished(compiled ? "Stopped by a runtime error." : "The program did not compile. The console lists the errors.");
    }
  };
  worker.onerror = (event) => {
    failed = true;
    print(`could not run: ${event.message}\n`);
    stop("The compiler could not start.");
  };

  const message: ToWorker = {
    type: "run",
    source,
    input: byId<HTMLTextAreaElement>("input").value,
    optimize: program.optimize,
    canvas: offscreen,
    screen: { width: window.screen.width, height: window.screen.height },
    files: [...(byId<HTMLInputElement>("files").files ?? [])],
  };
  worker.postMessage(message, [offscreen]);
  stopButton.disabled = false;
  setStatus("Compiling...");
}

exampleMenu(byId<HTMLSelectElement>("example"));
optimize.addEventListener("change", () => (program.optimize = optimize.checked));
runButton.addEventListener("click", run);
stopButton.addEventListener("click", () => stop("Stopped."));
const page = byId("page-playground");
document.addEventListener("keydown", (event) => {
  // The editor handles its own Ctrl+Enter and marks the event as used.
  if (!page.hidden && !event.defaultPrevented && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    run();
  }
});

byId("save").addEventListener("click", () => {
  if (!canvas) return setStatus("Run a program first, then save its drawing.");
  // The shown canvas belongs to the worker, so copy it before saving.
  const copy = el("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext("2d")!.drawImage(canvas, 0, 0);
  copy.toBlob((blob) => {
    if (!blob) return setStatus("The drawing could not be saved.", true);
    const link = el("a", { href: URL.createObjectURL(blob), download: "sketch.png" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
});
