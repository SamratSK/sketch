// A surface that writes down every drawing call. Used by tests and the command line.
import { formatValue } from "../compiler/op.ts";
import type { Surface } from "./surface.ts";

const color = (c: number | null) => (c === null ? "none" : formatValue("color", c));

export class Recorder implements Surface {
  log: string[] = [];

  private add(...parts: (string | number)[]): void {
    this.log.push(parts.join(" "));
  }

  size(width: number, height: number) {
    this.add("size", width, height);
  }
  clear(c: number) {
    this.add("clear", color(c));
  }
  point(x: number, y: number, c: number) {
    this.add("point", x, y, color(c));
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke: number, weight: number) {
    this.add("line", x1, y1, x2, y2, color(stroke), weight);
  }
  rect(x: number, y: number, w: number, h: number, fill: number | null, stroke: number | null, weight: number) {
    this.add("rect", x, y, w, h, color(fill), color(stroke), weight);
  }
  ellipse(cx: number, cy: number, w: number, h: number, fill: number | null, stroke: number | null, weight: number) {
    this.add("ellipse", cx, cy, w, h, color(fill), color(stroke), weight);
  }
}
