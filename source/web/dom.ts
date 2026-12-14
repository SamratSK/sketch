// Small helpers for building the page.
import { highlight } from "./highlight.ts";

type Child = Node | string | false | undefined;

/** `el("button", { class: "chip", onclick: pick }, "int")` */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value as EventListener);
    else element.setAttribute(name, value === true ? "" : String(value));
  }
  element.append(...children.filter((c): c is Node | string => c !== undefined && c !== false));
  return element;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Source code as coloured spans. */
export function colored(code: string): Node[] {
  return highlight(code).map((part) =>
    part.kind === "plain" ? document.createTextNode(part.text) : el("span", { class: part.kind }, part.text),
  );
}
