// Links a compiler view to the editor: pointing at something marks where it
// came from, and clicking keeps the mark.

export type Place = { line: number; col: number; length?: number };

export function follower(show: (places: Place[]) => void) {
  let kept: { element: Element; places: Place[]; describe?: () => void } | undefined;

  return function follow(element: HTMLElement, places: Place[], describe?: () => void): void {
    const preview = () => {
      show(places);
      describe?.();
    };
    const restore = () => {
      show(kept?.places ?? []);
      kept?.describe?.();
    };
    element.addEventListener("pointerenter", preview);
    element.addEventListener("pointerleave", restore);
    element.addEventListener("focusin", preview);
    element.addEventListener("focusout", restore);
    element.addEventListener("click", () => {
      kept?.element.classList.remove("kept");
      element.classList.add("kept");
      kept = { element, places, describe };
      preview();
    });
  };
}

export type Follow = ReturnType<typeof follower>;
