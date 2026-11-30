// Draws on a canvas with the browser's 2D context.
import type { Surface } from "../runtime/surface.ts";

function css(color: number): string {
  return `rgba(${(color >>> 16) & 255},${(color >>> 8) & 255},${color & 255},${(color >>> 24) / 255})`;
}

export class CanvasSurface implements Surface {
  private context: OffscreenCanvasRenderingContext2D;
  private lastFill: number | undefined; // avoids rebuilding the colour text per pixel

  constructor(private canvas: OffscreenCanvas) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("this browser cannot draw on a canvas in a worker");
    this.context = context;
    this.size(100, 100);
  }

  private useFill(color: number): void {
    if (color === this.lastFill) return;
    this.context.fillStyle = css(color);
    this.lastFill = color;
  }

  size(width: number, height: number): void {
    this.canvas.width = width; // also resets the context
    this.canvas.height = height;
    this.lastFill = undefined;
    this.useFill(0xffcccccc | 0);
    this.context.fillRect(0, 0, width, height);
  }

  clear(color: number): void {
    this.useFill(color);
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  point(x: number, y: number, color: number): void {
    this.useFill(color);
    this.context.fillRect(x, y, 1, 1);
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: number, weight: number): void {
    this.context.beginPath();
    this.context.moveTo(x1, y1);
    this.context.lineTo(x2, y2);
    this.paint(null, stroke, weight);
  }

  rect(x: number, y: number, w: number, h: number, fill: number | null, stroke: number | null, weight: number): void {
    this.context.beginPath();
    this.context.rect(x, y, w, h);
    this.paint(fill, stroke, weight);
  }

  ellipse(cx: number, cy: number, w: number, h: number, fill: number | null, stroke: number | null, weight: number): void {
    this.context.beginPath();
    this.context.ellipse(cx, cy, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
    this.paint(fill, stroke, weight);
  }

  private paint(fill: number | null, stroke: number | null, weight: number): void {
    if (fill !== null) {
      this.useFill(fill);
      this.context.fill();
    }
    // The canvas ignores a width of 0 and keeps the old one, so skip it here.
    if (stroke !== null && weight > 0) {
      this.context.strokeStyle = css(stroke);
      this.context.lineWidth = weight;
      this.context.lineCap = "round";
      this.context.stroke();
    }
  }
}
