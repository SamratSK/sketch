// A workspace like a code editor's: panels with tabs that can be resized,
// dragged elsewhere, split, floated (Shift while dragging) and maximised. The
// docking itself is dockview's; the arrangement is remembered between visits.
import type { DockviewApi, IDockviewPanel } from "dockview-core";
// This build brings its own style sheet; the module build does not.
import { createDockview, themeAbyssSpaced } from "dockview-core/dist/dockview-core.js";
import { el } from "./dom.ts";

export type PanelSpec = { id: string; title: string; element: HTMLElement };

export type Placement = {
  /** Next to which panel, and on which side. The first panel has neither. */
  by?: string;
  side?: "right" | "below" | "within";
  width?: number; // a share of the workspace
  height?: number;
};

export type Arrangement = Record<string, Placement>;

type Options = {
  name: string; // under which the arrangement is remembered
  panels: PanelSpec[];
  /** The starting arrangement, in the order the panels are added. */
  arrange(narrow: boolean): Arrangement;
  /** Called when a panel comes into view or leaves it. */
  visible?(id: string, visible: boolean): void;
  /** Called when the user moves to another panel. */
  active?(id: string): void;
};

const ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/></svg>';

export function createWorkspace(host: HTMLElement, options: Options) {
  // The panels' contents are made beforehand and moved in here.
  const contents = new Map(options.panels.map((p) => [p.id, p.element]));
  const badges = new Map(options.panels.map((p) => [p.id, el("span", { class: "number", hidden: true })]));

  const dock: DockviewApi = createDockview(host, {
    // The library wants a number; the style sheet owns it.
    theme: { ...themeAbyssSpaced, gap: parseFloat(getComputedStyle(host).getPropertyValue("--dock-gap")) },
    defaultRenderer: "always", // a hidden panel keeps its canvas, editor and scroll position
    createComponent: ({ id }) => ({ element: contents.get(id)!, init() {} }),
    // Tabs without a close button, so that no panel can be lost.
    defaultTabComponent: "text",
    createTabComponent: ({ id }) => {
      const title = el("span", {});
      const element = el("div", { class: "panel-tab" }, title, badges.get(id));
      return { element, init: (params) => void (title.textContent = params.title) };
    },
    createRightHeaderActionComponent: () => {
      const element = el("button", { type: "button", class: "maximize", title: "Maximise or restore", "aria-label": "Maximise or restore" });
      element.innerHTML = ICON;
      return {
        element,
        init({ api }) {
          element.onclick = () => (api.isMaximized() ? api.exitMaximized() : api.maximize());
        },
        dispose() {},
      };
    },
  });

  const narrow = () => host.clientWidth < 700;
  const key = () => `sketch-layout:${options.name}:${narrow() ? "narrow" : "wide"}`;

  function arrange(): void {
    dock.clear();
    for (const [id, place] of Object.entries(options.arrange(narrow()))) {
      dock.addPanel({
        id,
        component: id,
        title: options.panels.find((p) => p.id === id)!.title,
        position: place.by ? { referencePanel: place.by, direction: place.side! } : undefined,
        initialWidth: place.width && Math.round(host.clientWidth * place.width),
        initialHeight: place.height && Math.round(host.clientHeight * place.height),
        inactive: place.side === "within",
      });
    }
  }

  function restore(): boolean {
    try {
      const saved = localStorage.getItem(key());
      if (!saved) return false;
      dock.fromJSON(JSON.parse(saved));
      // An arrangement from an older version may lack a panel.
      return options.panels.every((p) => dock.getPanel(p.id)) && dock.panels.length === options.panels.length;
    } catch {
      return false;
    }
  }

  if (!restore()) arrange();

  const watched = new Set<IDockviewPanel>();
  function watch(): void {
    for (const panel of dock.panels) {
      if (watched.has(panel)) continue;
      watched.add(panel);
      panel.api.onDidVisibilityChange((event) => options.visible?.(panel.id, event.isVisible));
      options.visible?.(panel.id, panel.api.isVisible);
    }
  }
  watch();
  dock.onDidAddPanel(watch);
  dock.onDidActivePanelChange(({ panel }) => panel && options.active?.(panel.id));

  let saving: ReturnType<typeof setTimeout> | undefined;
  dock.onDidLayoutChange(() => {
    clearTimeout(saving);
    saving = setTimeout(() => {
      if (!host.offsetParent) return; // a hidden workspace has no sizes worth keeping
      try {
        localStorage.setItem(key(), JSON.stringify(dock.toJSON()));
      } catch {
        // storage is turned off or full: the arrangement lasts until reload
      }
    }, 300);
  });

  return {
    show(id: string): void {
      dock.getPanel(id)?.api.setActive();
    },
    isVisible: (id: string) => !!dock.getPanel(id)?.api.isVisible,
    /** A small number on a panel's tab. */
    badge(id: string, text: string, alert = false): void {
      const badge = badges.get(id)!;
      badge.hidden = false;
      badge.textContent = text;
      badge.classList.toggle("alert", alert);
    },
    reset(): void {
      try {
        localStorage.removeItem(key());
      } catch {}
      if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
      arrange();
      watch();
    },
  };
}

export type Workspace = ReturnType<typeof createWorkspace>;
