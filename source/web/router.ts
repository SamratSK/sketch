// A small router on the browser's History API: real paths such as
// /compiler/ast, no "#" addresses. The server answers every route with the page.
import { SECTION_IDS } from "./reference-data.ts";

export const STAGES = ["tokens", "ast", "symbols", "tac", "optimization", "target", "errors"] as const;
export type Stage = (typeof STAGES)[number];

export type Route =
  | { page: "home" }
  | { page: "playground" }
  | { page: "compiler"; stage: Stage }
  | { page: "reference"; section: string }
  | { page: "missing" };

/** The part of a path below the folder the site is served from. */
export function routePath(pathname: string, base: string): string {
  return pathname.startsWith(base) ? pathname.slice(base.length) : pathname.replace(/^\//, "");
}

export function matchRoute(path: string): Route {
  const [page = "", part, ...rest] = path.replace(/\/+$/, "").split("/");
  if (rest.length === 0) {
    if (page === "" && !part) return { page: "home" };
    if (page === "playground" && !part) return { page };
    if (page === "compiler") {
      const stage = (part ?? "tokens") as Stage;
      if (STAGES.includes(stage)) return { page, stage };
    }
    if (page === "reference") {
      const section = part ?? "language";
      if (section === "language" || SECTION_IDS.includes(section)) return { page, section };
    }
  }
  return { page: "missing" };
}

/**
 * Shows the route in the address bar, and again whenever it changes. `moved` is
 * true after a link was followed, false for the first view and for Back.
 */
export function startRouter(show: (route: Route, url: URL, moved: boolean) => void): void {
  const base = new URL(document.baseURI).pathname;
  const render = (moved: boolean) => {
    const url = new URL(location.href);
    show(matchRoute(routePath(url.pathname, base)), url, moved);
  };

  document.addEventListener("click", (event) => {
    const link = (event.target as Element).closest?.("a");
    const href = link?.getAttribute("href");
    if (!link || href == null || event.defaultPrevented) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (href.startsWith("#")) {
      // A jump inside the page, such as the skip link.
      event.preventDefault();
      document.getElementById(href.slice(1))?.focus();
      return;
    }
    const url = new URL(link.href);
    const ours = url.origin === location.origin && url.protocol === location.protocol && url.pathname.startsWith(base);
    if (!ours || link.target || link.hasAttribute("download")) return;
    event.preventDefault();
    if (url.href !== location.href) history.pushState(null, "", url);
    render(true);
  });
  addEventListener("popstate", () => render(false));
  render(false);
}
