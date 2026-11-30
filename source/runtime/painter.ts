// The drawing state (fill, stroke, weight) and one method per graphics built-in.
import type { Surface } from "./surface.ts";

export class Painter {
  private fillColor: number | null = 0xffffffff | 0;
  private strokeColor: number | null = 0xff000000 | 0;
  private weight = 1;

  constructor(private surface: Surface) {}

  size(width: number, height: number): void {
    this.surface.size(width, height);
  }

  background(color: number): void {
    this.surface.clear(color | (0xff000000 | 0)); // the canvas itself is never see-through
  }

  fill(color: number | null): void {
    this.fillColor = color;
  }

  stroke(color: number | null): void {
    this.strokeColor = color;
  }

  strokeWeight(weight: number): void {
    this.weight = weight;
  }

  point(x: number, y: number): void {
    const color = this.strokeColor;
    if (color === null) return;
    if (this.weight <= 1) this.surface.point(Math.floor(x), Math.floor(y), color);
    else this.surface.ellipse(x, y, this.weight, this.weight, color, null, 1);
  }

  line(x1: number, y1: number, x2: number, y2: number): void {
    if (this.strokeColor !== null) this.surface.line(x1, y1, x2, y2, this.strokeColor, this.weight);
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.surface.rect(x, y, w, h, this.fillColor, this.strokeColor, this.weight);
  }

  ellipse(cx: number, cy: number, w: number, h: number): void {
    this.surface.ellipse(cx, cy, w, h, this.fillColor, this.strokeColor, this.weight);
  }
}
