// The reference page: the language, then every built-in, searchable.
import { byId, colored, el } from "./dom.ts";
import { referenceSections, type Section } from "./reference-data.ts";

const GUIDE: [string, string][] = [
  ["Program shape", `// either plain statements\nint a = 1;\nprintln(a);\n\n// or functions\nvoid setup() { size(200, 200); }\nvoid draw() { }\nvoid mousePressed() { }`],
  ["Types and values", `boolean byte char color\nint float double String\nint[] a = new int[5];\nfloat[][] g = {{1, 2}, {3}};\nArrayList<Ball> balls;\nHashMap<String, Integer> ages;\nPVector PImage PGraphics PFont\ncolor c = #4CAF7C;`],
  ["Operators", `+  -  *  /  %\n==  !=  <  <=  >  >=\n&&  ||  !\n&  |  ^  ~  <<  >>  >>>\n=  +=  -=  *=  /=  %=  ++  --\ncondition ? yes : no\nint(2.7)  float(n)  str(n)`],
  ["Statements", `if (a > b) { } else { }\nwhile (a > 0) { a--; }\nfor (int i = 0; i < 9; i++) { }\nfor (int v : list) { }\nswitch (a) { case 1: break; default: break; }\nbreak;  continue;\nreturn a;`],
  ["Functions", `float half(float x) {\n  return x / 2;\n}\n\nvoid setup() {\n  println(half(9));\n}`],
  ["Classes", `class Ball extends Shape {\n  float x = 0;\n  Ball(float x) { super(); this.x = x; }\n  void show() { circle(x, 0, 9); }\n}\nBall b = new Ball(5);\nb.show();`],
  ["Input and output", `int n = readInt();     // from the input box\nfloat f = readFloat();\nString s = readString();\nprint(n);  println(s);  // to the console`],
];

const NOT_INCLUDED =
  "3D, shaders, shape files, JSON, XML, tables, exceptions, interfaces, import, threads, window functions, long, static fields, do-while, Object, nested classes, casts to a class and the f suffix on numbers.";

const nav = byId("reference-nav");
const content = byId("reference-content");
const search = byId<HTMLInputElement>("reference-search");
const sections = referenceSections();
let current = "language";

const links = new Map(
  [{ id: "language", title: "Language", entries: [] }, ...sections].map((s) => {
    const link = el(
      "a",
      { href: s.id === "language" ? "reference" : `reference/${s.id}` },
      s.title,
      s.entries.length > 0 && el("span", { class: "number" }, String(s.entries.length)),
    );
    nav.append(el("li", {}, link));
    return [s.id, link];
  }),
);

function listing(section: Section, entries = section.entries): HTMLElement {
  return el(
    "dl",
    { class: "entries" },
    ...entries.flatMap((entry) => [
      el("dt", {}, el("code", {}, entry.name)),
      el("dd", {}, entry.doc ? el("p", {}, entry.doc) : "", ...entry.signatures.map((s) => el("code", {}, ...colored(s)))),
    ]),
  );
}

function guide(): Node[] {
  return [
    el("h2", {}, "Language"),
    el("p", { class: "lead" }, "A program is plain statements, or global declarations with setup(), draw() and your own functions."),
    el("div", { class: "guide" }, ...GUIDE.map(([title, code]) =>
      el("section", {}, el("h3", {}, title), el("pre", { tabindex: 0 }, ...colored(code))))),
    el("h3", {}, "Not part of Sketch"),
    el("p", {}, NOT_INCLUDED),
  ];
}

function results(wanted: string): Node[] {
  let total = 0;
  const found = sections.flatMap((section) => {
    const entries = section.entries.filter(
      (e) => [e.name, e.doc ?? "", ...e.signatures].some((s) => s.toLowerCase().includes(wanted)),
    );
    if (entries.length === 0) return [];
    total += entries.length;
    return [el("h3", {}, el("a", { href: `reference/${section.id}`, onclick: () => (search.value = "") }, section.title)), listing(section, entries)];
  });
  return [
    el("h2", {}, total === 0 ? "Nothing found" : `${total} found`),
    total === 0 ? el("p", {}, `No built-in matches "${search.value.trim()}". Try part of a name, such as "text" or "color".`) : el("span"),
    ...found,
  ];
}

function draw(): void {
  const wanted = search.value.trim().toLowerCase();
  for (const [id, link] of links) {
    if (id === current && !wanted) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (wanted) return void content.replaceChildren(...results(wanted));
  const section = sections.find((s) => s.id === current);
  if (!section) return void content.replaceChildren(...guide());
  content.replaceChildren(
    el("h2", {}, section.title),
    section.note ? el("p", { class: "lead" }, section.note) : el("span"),
    listing(section),
  );
}

export function showReference(section: string): void {
  if (section !== current) search.value = "";
  current = section;
  draw();
}

search.addEventListener("input", draw);
