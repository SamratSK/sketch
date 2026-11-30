// Draws on a canvas with the browser's 2D context.
import { cssColor } from "../runtime/color.ts";
import { CONSTANTS as C } from "../runtime/constants.ts";
import { type PImage, tinted } from "../runtime/image.ts";
import type { Box, Font, Matrix, PathStep, Style, Surface } from "../runtime/surface.ts";

/** ARGB numbers from the bytes of canvas image data, and back. */
export function toPixels(data: Uint8ClampedArray): number[] {
  return Array.from({ length: data.length / 4 }, (_, i) =>
    (data[i * 4 + 3]! << 24) | (data[i * 4]! << 16) | (data[i * 4 + 1]! << 8) | data[i * 4 + 2]!,
  );
}

export function toImageData(pixels: number[], width: number, height: number): ImageData {
  const out = new ImageData(width, height);
  const count = Math.min(pixels.length, width * height);
  for (let i = 0; i < count; i++) {
    const c = pixels[i]!;
    out.data[i * 4] = (c >>> 16) & 255;
    out.data[i * 4 + 1] = (c >>> 8) & 255;
    out.data[i * 4 + 2] = c & 255;
    out.data[i * 4 + 3] = c >>> 24;
  }
  return out;
}

/** A canvas holding a copy of an image, kept until the image changes. */
const copies = new WeakMap<PImage, { version: number; tint: number | null; canvas: OffscreenCanvas }>();

function copyOf(img: PImage, tint: number | null): OffscreenCanvas {
  const known = copies.get(img);
  if (known && known.version === img.version && known.tint === tint) return known.canvas;
  const canvas = new OffscreenCanvas(img.width, img.height);
  const shown = tint === null ? img : tinted(img, tint);
  canvas.getContext("2d")!.putImageData(toImageData(shown.pixels, img.width, img.height), 0, 0);
  copies.set(img, { version: img.version, tint, canvas });
  return canvas;
}

const cssFont = (f: Font) =>
  `${f.italic ? "italic " : ""}${f.bold ? "bold " : ""}${f.size}px ${JSON.stringify(f.family)}, sans-serif`;

export class CanvasSurface implements Surface {
  protected context: OffscreenCanvasRenderingContext2D;
  private lastFill: number | undefined; // avoids rebuilding the colour text per pixel
  private matrix: Matrix = [1, 0, 0, 1, 0, 0];
  private composite: GlobalCompositeOperation = "source-over";
  private clipped = false;
  private seen: ImageData | undefined; // the pixels, remembered while nothing draws

  constructor(protected canvas: OffscreenCanvas) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("this browser cannot draw on a canvas in a worker");
    this.context = context;
    this.size(100, 100);
  }

  private useFill(color: number): void {
    this.seen = undefined; // something is about to be drawn
    if (color === this.lastFill) return;
    this.context.fillStyle = cssColor(color);
    this.lastFill = color;
  }

  size(width: number, height: number): void {
    this.canvas.width = width; // also resets the context
    this.canvas.height = height;
    this.lastFill = undefined;
    this.seen = undefined;
    this.matrix = [1, 0, 0, 1, 0, 0];
    this.composite = "source-over";
    this.clipped = false;
    this.clear(0xffcccccc | 0);
  }

  transform(m: Matrix): void {
    this.matrix = m;
    this.context.setTransform(...m);
  }

  clear(color: number): void {
    // background() replaces the whole canvas, whatever the transform and blend mode.
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.globalCompositeOperation = "source-over";
    this.useFill(color);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.setTransform(...this.matrix);
    this.context.globalCompositeOperation = this.composite;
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

  image(img: PImage, source: Box, dest: Box, tint: number | null): void {
    if (source[2] <= 0 || source[3] <= 0) return;
    this.seen = undefined;
    this.context.drawImage(copyOf(img, tint), ...source, ...dest);
  }

  private snapshot(): ImageData {
    return (this.seen ??= this.context.getImageData(0, 0, this.canvas.width, this.canvas.height));
  }

  getPixel(x: number, y: number): number {
    const { width, height } = this.canvas;
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    const { data } = this.snapshot();
    const i = (y * width + x) * 4;
    return (data[i + 3]! << 24) | (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
  }

  setPixel(x: number, y: number, color: number): void {
    const one = toImageData([color], 1, 1);
    this.context.putImageData(one, x, y);
    // Keep the remembered pixels right, so get() and set() in a loop stay quick.
    const { width, height } = this.canvas;
    if (this.seen && x >= 0 && y >= 0 && x < width && y < height) this.seen.data.set(one.data, (y * width + x) * 4);
  }

  readPixels(): number[] {
    return toPixels(this.snapshot().data);
  }

  writePixels(pixels: number[]): void {
    this.seen = undefined;
    this.context.putImageData(toImageData(pixels, this.canvas.width, this.canvas.height), 0, 0);
  }

  clip(box: Box | null): void {
    // A canvas can only undo a clip by restoring, which also resets the rest.
    if (this.clipped) {
      this.context.restore();
      this.lastFill = undefined;
      this.context.setTransform(...this.matrix);
      this.context.globalCompositeOperation = this.composite;
      this.clipped = false;
    }
    if (!box) return;
    this.context.save();
    this.context.beginPath();
    this.context.rect(...box);
    this.context.clip();
    this.clipped = true;
  }

  blendMode(name: string): void {
    this.composite = name as GlobalCompositeOperation;
    this.context.globalCompositeOperation = this.composite;
  }

  private paint(style: Style): void {
    this.seen = undefined;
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
