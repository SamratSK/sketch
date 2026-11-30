// Draws on a canvas with the browser's 2D context.
import { cssColor } from "../runtime/color.ts";
import { CONSTANTS as C } from "../runtime/constants.ts";
import type { Font, Matrix, PathStep, Style, Surface } from "../runtime/surface.ts";

const cssFont = (f: Font) =>
  `${f.italic ? "italic " : ""}${f.bold ? "bold " : ""}${f.size}px ${JSON.stringify(f.family)}, sans-serif`;

export class CanvasSurface implements Surface {
  protected context: OffscreenCanvasRenderingContext2D;
  private lastFill: number | undefined; // avoids rebuilding the colour text per pixel

  constructor(protected canvas: OffscreenCanvas) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("this browser cannot draw on a canvas in a worker");
    this.context = context;
    this.size(100, 100);
  }

  private useFill(color: number): void {
    if (color === this.lastFill) return;
    this.context.fillStyle = cssColor(color);
    this.lastFill = color;
  }

  size(width: number, height: number): void {
    this.canvas.width = width; // also resets the context
    this.canvas.height = height;
    this.lastFill = undefined;
    this.clear(0xffcccccc | 0);
  }

  transform(m: Matrix): void {
    this.context.setTransform(...m);
  }

  clear(color: number): void {
    // background() fills the whole canvas, whatever the transform is.
    const matrix = this.context.getTransform();
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.useFill(color);
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.setTransform(matrix);
  }

  point(x: number, y: number, color: number): void {
    this.useFill(color);
    this.context.fillRect(x, y, 1, 1);
  }

  line(x1: number, y1: number, x2: number, y2: number, style: Style): void {
    this.context.beginPath();
    this.context.moveTo(x1, y1);
    this.context.lineTo(x2, y2);
    this.paint({ ...style, fill: null });
  }

  rect(x: number, y: number, w: number, h: number, style: Style): void {
    this.context.beginPath();
    this.context.rect(x, y, w, h);
    this.paint(style);
  }

  ellipse(cx: number, cy: number, w: number, h: number, style: Style): void {
    this.context.beginPath();
    this.context.ellipse(cx, cy, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
    this.paint(style);
  }

  arc(cx: number, cy: number, w: number, h: number, start: number, stop: number, mode: number, style: Style): void {
    const [rx, ry] = [Math.abs(w) / 2, Math.abs(h) / 2];
    const trace = (pie: boolean) => {
      this.context.beginPath();
      if (pie) this.context.moveTo(cx, cy);
      this.context.ellipse(cx, cy, rx, ry, 0, start, stop);
    };
    // Without a mode Processing fills a pie slice but outlines only the curve.
    trace(mode === C.PIE || mode === 0);
    if (mode !== 0) this.context.closePath();
    if (mode === 0 || mode === C.OPEN) {
      this.paint({ ...style, stroke: null });
      trace(false);
      return this.paint({ ...style, fill: null });
    }
    this.paint(style);
  }

  path(steps: PathStep[], style: Style): void {
    const c = this.context;
    c.beginPath();
    for (const s of steps) {
      if (s[0] === "M") c.moveTo(s[1], s[2]);
      else if (s[0] === "L") c.lineTo(s[1], s[2]);
      else if (s[0] === "Q") c.quadraticCurveTo(s[1], s[2], s[3], s[4]);
      else if (s[0] === "C") c.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]);
      else c.closePath();
    }
    this.paint(style);
  }

  text(text: string, x: number, y: number, color: number, font: Font, alignX: number, alignY: number): void {
    const c = this.context;
    c.font = cssFont(font);
    c.textAlign = alignX === C.CENTER ? "center" : alignX === C.RIGHT ? "right" : "left";
    c.textBaseline = alignY === C.CENTER ? "middle" : alignY === C.TOP ? "top" : alignY === C.BOTTOM ? "bottom" : "alphabetic";
    this.useFill(color);
    c.fillText(text, x, y);
  }

  textWidth(text: string, font: Font): number {
    this.context.font = cssFont(font);
    return this.context.measureText(text).width;
  }

  private paint(style: Style): void {
    if (style.fill !== null) {
      this.useFill(style.fill);
      this.context.fill("evenodd"); // contours cut holes
    }
    // The canvas ignores a width of 0 and keeps the old one, so skip it here.
    if (style.stroke !== null && style.weight > 0) {
      this.context.strokeStyle = cssColor(style.stroke);
      this.context.lineWidth = style.weight;
      this.context.lineCap = style.cap;
      this.context.lineJoin = style.join;
      this.context.stroke();
    }
  }
}
