// A surface that writes down every drawing call. Used by tests and the command line.
import { formatValue } from "../compiler/op.ts";
import type { Font, Matrix, PathStep, Style, Surface } from "./surface.ts";

const color = (c: number | null) => (c === null ? "none" : formatValue("color", c));
const number = (v: number) => String(Math.round(v * 10000) / 10000 || 0);
const style = (s: Style) =>
  [color(s.fill), color(s.stroke), number(s.weight), s.cap === "round" ? "" : s.cap, s.join === "miter" ? "" : s.join]
    .filter(Boolean)
    .join(" ");

export class Recorder implements Surface {
  log: string[] = [];

  protected add(...parts: (string | number)[]): void {
    this.log.push(parts.map((p) => (typeof p === "number" ? number(p) : p)).join(" "));
  }

  size(width: number, height: number) {
    this.add("size", width, height);
  }
  transform(m: Matrix) {
    this.add("transform", ...m);
  }
  clear(c: number) {
    this.add("clear", color(c));
  }
  point(x: number, y: number, c: number) {
    this.add("point", x, y, color(c));
  }
  line(x1: number, y1: number, x2: number, y2: number, s: Style) {
    this.add("line", x1, y1, x2, y2, color(s.stroke), s.weight);
  }
  rect(x: number, y: number, w: number, h: number, s: Style) {
    this.add("rect", x, y, w, h, style(s));
  }
  ellipse(cx: number, cy: number, w: number, h: number, s: Style) {
    this.add("ellipse", cx, cy, w, h, style(s));
  }
  arc(cx: number, cy: number, w: number, h: number, start: number, stop: number, mode: number, s: Style) {
    this.add("arc", cx, cy, w, h, start, stop, mode, style(s));
  }
  path(steps: PathStep[], s: Style) {
    this.add("path", ...steps.flat(), style(s));
  }
  text(text: string, x: number, y: number, c: number, font: Font, alignX: number, alignY: number) {
    this.add("text", text, x, y, color(c), font.size, font.family, alignX, alignY);
  }
  /** There are no fonts here, so every character counts as 0.6 of the size. */
  textWidth(text: string, font: Font) {
    return text.length * font.size * 0.6;
  }
}
