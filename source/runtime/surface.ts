/**
 * What a drawing target must be able to do. Colours are signed 32-bit ARGB
 * numbers; a null fill or stroke means "do not draw that part".
 * A surface starts 100x100 gray, and size() repaints it gray.
 */
export interface Surface {
  size(width: number, height: number): void;
  clear(color: number): void;
  point(x: number, y: number, color: number): void;
  line(x1: number, y1: number, x2: number, y2: number, stroke: number, weight: number): void;
  rect(x: number, y: number, w: number, h: number, fill: number | null, stroke: number | null, weight: number): void;
  ellipse(cx: number, cy: number, w: number, h: number, fill: number | null, stroke: number | null, weight: number): void;
}
