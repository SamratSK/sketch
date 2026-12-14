// Starts the page: the router, and the parts that every page shares.
import { resetCompiler, showStage } from "./compiler-view.ts";
import { byId, colored, el } from "./dom.ts";
import { EXAMPLES, HERO } from "./examples.ts";
import { loadExample, openPlayground, resetPlayground } from "./playground.ts";
import { showReference } from "./reference-view.ts";
import { type Route, startRouter } from "./router.ts";

const TITLES: Record<Route["page"], string> = {
  home: "Sketch: a small graphics language and its compiler",
  playground: "Playground · Sketch",
  compiler: "Compiler stages · Sketch",
  reference: "Reference · Sketch",
  missing: "Page not found · Sketch",
};

byId("hero-code").append(
  ...HERO.trim().split("\n").flatMap((line, i) => [
    el("span", { class: "line-number" }, String(i + 1)),
    ...colored(line + "\n"),
  ]),
);

for (const list of document.querySelectorAll("[data-examples]")) {
  list.append(
    ...EXAMPLES.map((example) => el("li", {}, el("a", { href: `playground?example=${example.id}` }, example.name))),
  );
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-reset]")) {
  button.addEventListener("click", () => (button.dataset.reset === "compiler" ? resetCompiler() : resetPlayground()));
}

let shown: HTMLElement | undefined;

startRouter((route, url, moved) => {
  const page = byId(`page-${route.page}`);
  const changed = page !== shown;
  for (const other of document.querySelectorAll<HTMLElement>("[data-page]")) other.hidden = other !== page;
  shown = page;
  // The workspaces fill the window, as a code editor does.
  document.body.classList.toggle("ide-open", page.classList.contains("ide"));
  document.title = TITLES[route.page];
  for (const link of document.querySelectorAll<HTMLAnchorElement>("[data-nav]")) {
    if (link.dataset.nav === route.page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (moved && changed) scrollTo({ top: 0, behavior: "instant" });

  if (route.page === "playground") {
    openPlayground();
    const example = url.searchParams.get("example");
    if (example) {
      loadExample(example);
      // Taken once: Back and reload must not throw away later edits.
      history.replaceState(null, "", url.pathname);
    }
  }
  // Choosing another stage's tab changes the address without adding to history.
  if (route.page === "compiler") showStage(route.stage, (stage) => history.replaceState(null, "", `compiler/${stage}`));
  if (route.page === "reference") showReference(route.section);

  if (!moved) return;
  if (changed) {
    page.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  } else {
    // Within a page, only move if the new content starts out of sight.
    const content = page.querySelector<HTMLElement>("[data-content]");
    const top = content?.getBoundingClientRect().top ?? 0;
    if (content && (top < 0 || top > innerHeight * 0.7)) content.scrollIntoView({ block: "start" });
  }
});
