// The drawing state (style, modes, transform, shape being built) and one method
// per drawing operation. It turns Processing's rules into calls on a Surface.
import { alphaOf, blueOf, greenOf, hsbToRgb, packColor, redOf, rgbToHsb } from "./color.ts";
import { CONSTANTS as C } from "./constants.ts";
import { BLENDS, type PImage } from "./image.ts";
import { curveSegment, outline, pieces, polygon, roundedRect, type Vertex } from "./shapes.ts";
import type { Box, Font, Matrix, PathStep, Style, Surface } from "./surface.ts";

/** An image that can also be drawn into, made by createGraphics(). */
export type Graphics = PImage & { painter: Painter };

/** A drawing call that makes no sense, such as pop() without push(). */
export class DrawingError extends Error {}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const MAX_STACK = 1000;
const MAX_VERTICES = 1_000_000;

type Settings = Style & {
  rectMode: number;
  ellipseMode: number;
  colorMode: number;
  maxima: [number, number, number, number]; // the top of each colour range
  tightness: number;
  font: Font;
  alignX: number;
  alignY: number;
  leading: number | undefined;
  imageMode: number;
  tint: number | null;
};

const defaults = (): Settings => ({
  fill: 0xffffffff | 0,
  stroke: 0xff000000 | 0,
  weight: 1,
  cap: "round",
  join: "miter",
  rectMode: C.CORNER,
  ellipseMode: C.CENTER,
  colorMode: C.RGB,
  maxima: [255, 255, 255, 255],
  tightness: 0,
  font: { family: "sans-serif", size: 12, bold: false, italic: false },
  alignX: C.LEFT,
  alignY: C.BASELINE,
  leading: undefined,
  imageMode: C.CORNER,
  tint: null,
});

export class Painter {
  width = 100;
  height = 100;
  pixels: number[] | null = null; // filled by loadPixels()
  private settings = defaults();
  private matrix: Matrix = IDENTITY;
  private matrices: Matrix[] = [];
  private styles: Settings[] = [];
  private shape: { kind: number; vertices: Vertex[]; contours: Vertex[][]; contour?: Vertex[] } | undefined;

  constructor(readonly surface: Surface) {}

  size(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.matrix = IDENTITY;
    this.pixels = null;
    this.surface.size(width, height);
  }

  /** The canvas as an image. */
  snapshot(): PImage {
    return { width: this.width, height: this.height, pixels: this.surface.readPixels(), version: 0 };
  }

  restore(img: PImage): void {
    this.surface.writePixels(img.pixels);
  }

  // ---------- images ----------

  imageMode(mode: number): void {
    this.settings.imageMode = mode;
  }

  tint(color: number | null): void {
    this.settings.tint = color;
  }

  image(img: PImage, x: number, y: number, w = img.width, h = img.height, source?: Box): void {
    const dest = this.box(this.settings.imageMode, x, y, w, h);
    this.surface.image(img, source ?? [0, 0, img.width, img.height], dest, this.settings.tint);
  }

  blendMode(mode: number): void {
    const names: Record<number, string> = {
      [BLENDS.BLEND]: "source-over", [BLENDS.ADD]: "lighter", [BLENDS.LIGHTEST]: "lighten", [BLENDS.DARKEST]: "darken",
      [BLENDS.DIFFERENCE]: "difference", [BLENDS.EXCLUSION]: "exclusion", [BLENDS.MULTIPLY]: "multiply",
      [BLENDS.SCREEN]: "screen", [BLENDS.OVERLAY]: "overlay", [BLENDS.HARD_LIGHT]: "hard-light",
      [BLENDS.SOFT_LIGHT]: "soft-light", [BLENDS.DODGE]: "color-dodge", [BLENDS.BURN]: "color-burn",
    };
    const name = names[mode];
    if (!name) throw new DrawingError("blendMode() does not support this mode; blend() does");
    this.surface.blendMode(name);
  }

  clip(a: number, b: number, c: number, d: number): void {
    this.surface.clip(this.box(this.settings.imageMode, a, b, c, d));
  }

  noClip(): void {
    this.surface.clip(null);
  }

  /** Every draw() starts without a transform or an unfinished shape. */
  beginFrame(): void {
    this.matrices = [];
    this.shape = undefined;
    this.resetMatrix();
  }

  // ---------- colour ----------

  /** A colour from numbers in the current colour mode: gray, or three channels. */
  color(values: number[], alpha?: number): number {
    const [max1, max2, max3, maxA] = this.settings.maxima;
    const a = alpha === undefined ? 255 : (alpha / maxA) * 255;
    if (values.length === 1) {
      const gray = (values[0]! / (this.settings.colorMode === C.HSB ? max3 : max1)) * 255;
      return packColor(gray, gray, gray, a);
    }
    const [x, y, z] = [values[0]! / max1, values[1]! / max2, values[2]! / max3];
    if (this.settings.colorMode !== C.HSB) return packColor(x * 255, y * 255, z * 255, a);
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    return packColor(...hsbToRgb(x, clamp(y), clamp(z)), a);
  }

  colorMode(mode: number, maxima?: number[]): void {
    if (mode !== C.RGB && mode !== C.HSB) throw new DrawingError("colorMode needs RGB or HSB");
    if (maxima?.some((m) => !(m > 0))) throw new DrawingError("a colour range must be above 0");
    this.settings.colorMode = mode;
    if (maxima) {
      const [a, b = a, c = a, d] = maxima as [number, number?, number?, number?];
      this.settings.maxima = [a, b!, c!, d ?? (maxima.length === 1 ? a : this.settings.maxima[3])];
    }
  }

  /** One part of a colour, in the current mode's range. */
  part(c: number, which: "red" | "green" | "blue" | "alpha" | "hue" | "saturation" | "brightness"): number {
    const [max1, max2, max3, maxA] = this.settings.maxima;
    if (which === "alpha") return (alphaOf(c) / 255) * maxA;
    if (which === "red") return (redOf(c) / 255) * max1;
    if (which === "green") return (greenOf(c) / 255) * max2;
    if (which === "blue") return (blueOf(c) / 255) * max3;
    const [h, s, b] = rgbToHsb(redOf(c), greenOf(c), blueOf(c));
    return which === "hue" ? h * max1 : which === "saturation" ? s * max2 : b * max3;
  }

  background(color: number): void {
    this.surface.clear(color | (0xff000000 | 0)); // the canvas itself is never see-through
  }

  // ---------- style ----------

  fill(color: number | null): void {
    this.settings.fill = color;
  }

  stroke(color: number | null): void {
    this.settings.stroke = color;
  }

  strokeWeight(weight: number): void {
    if (!(weight >= 0)) throw new DrawingError(`strokeWeight(${weight}) must not be negative`);
    this.settings.weight = weight;
  }

  strokeCap(kind: number): void {
    this.settings.cap = kind === C.SQUARE ? "butt" : kind === C.PROJECT ? "square" : "round";
  }

  strokeJoin(kind: number): void {
    this.settings.join = kind === C.BEVEL ? "bevel" : kind === C.ROUND ? "round" : "miter";
  }

  rectMode(mode: number): void {
    this.settings.rectMode = mode;
  }

  ellipseMode(mode: number): void {
    this.settings.ellipseMode = mode;
  }

  curveTightness(tightness: number): void {
    this.settings.tightness = tightness;
  }

  private style(): Style {
    const { fill, stroke, weight, cap, join } = this.settings;
    return { fill, stroke: weight > 0 ? stroke : null, weight, cap, join };
  }

  // ---------- shapes ----------

  /** Reads four numbers as a box [left, top, width, height] according to a mode. */
  private box(mode: number, a: number, b: number, c: number, d: number): [number, number, number, number] {
    if (mode === C.CENTER) return [a - c / 2, b - d / 2, c, d];
    if (mode === C.RADIUS) return [a - c, b - d, c * 2, d * 2];
    if (mode === C.CORNERS) return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)];
    return [a, b, c, d];
  }

  point(x: number, y: number): void {
    const { stroke, weight } = this.settings;
    if (stroke === null) return;
    if (weight <= 1) return this.surface.point(Math.floor(x), Math.floor(y), stroke);
    this.surface.ellipse(x, y, weight, weight, { ...this.style(), fill: stroke, stroke: null, weight: 1 });
  }

  line(x1: number, y1: number, x2: number, y2: number): void {
    if (this.settings.stroke !== null) this.surface.line(x1, y1, x2, y2, this.style());
  }

  rect(a: number, b: number, c: number, d: number, radii?: number[]): void {
    const [x, y, w, h] = this.box(this.settings.rectMode, a, b, c, d);
    if (radii) this.surface.path(roundedRect(x, y, w, h, radii), this.style());
    else this.surface.rect(x, y, w, h, this.style());
  }

  ellipse(a: number, b: number, c: number, d: number): void {
    const [x, y, w, h] = this.box(this.settings.ellipseMode, a, b, c, d);
    this.surface.ellipse(x + w / 2, y + h / 2, w, h, this.style());
  }

  arc(a: number, b: number, c: number, d: number, start: number, stop: number, mode = 0): void {
    if (stop < start) return;
    const [x, y, w, h] = this.box(this.settings.ellipseMode, a, b, c, d);
    this.surface.arc(x + w / 2, y + h / 2, w, h, start, Math.min(stop, start + Math.PI * 2), mode, this.style());
  }

  polygon(corners: [number, number][]): void {
    this.surface.path(polygon(corners, true), this.style());
  }

  bezier(p: number[]): void {
    const [x1, y1, ...rest] = p as [number, number, number, number, number, number, number, number];
    this.surface.path([["M", x1, y1], ["C", ...rest]], this.style());
  }

  curve(p: number[]): void {
    const [a, b, c, d] = [0, 2, 4, 6].map((i): [number, number] => [p[i]!, p[i + 1]!]) as [
      [number, number], [number, number], [number, number], [number, number],
    ];
    const steps: PathStep[] = [["M", ...b], curveSegment(a, b, c, d, this.settings.tightness)];
    this.surface.path(steps, this.style());
  }

  // ---------- shapes built from vertices ----------

  beginShape(kind = 0): void {
    this.shape = { kind, vertices: [], contours: [] };
  }

  vertex(v: Vertex): void {
    if (!this.shape) throw new DrawingError("vertex() must come between beginShape() and endShape()");
    const list = this.shape.contour ?? this.shape.vertices;
    if (list.length >= MAX_VERTICES) throw new DrawingError("the shape has too many vertices");
    list.push(v);
  }

  beginContour(): void {
    if (!this.shape) throw new DrawingError("beginContour() must be inside a shape");
    this.shape.contour = [];
  }

  endContour(): void {
    if (!this.shape?.contour) throw new DrawingError("endContour() without beginContour()");
    this.shape.contours.push(this.shape.contour);
    this.shape.contour = undefined;
  }

  endShape(mode = 0): void {
    const shape = this.shape;
    if (!shape) throw new DrawingError("endShape() without beginShape()");
    this.shape = undefined;
    const points = shape.vertices.map((v): [number, number] => [v.x, v.y]);
    if (shape.kind === C.POINTS) return points.forEach(([x, y]) => this.point(x, y));
    if (shape.kind !== 0 && shape.kind !== 20) {
      for (const piece of pieces(shape.kind, points)) this.surface.path(polygon(piece.corners, piece.closed), this.style());
      return;
    }
    const steps = outline(shape.vertices, mode === C.CLOSE, this.settings.tightness);
    for (const hole of shape.contours) steps.push(...outline(hole, true, this.settings.tightness));
    if (steps.length > 0) this.surface.path(steps, this.style());
  }

  // ---------- transform ----------

  private setMatrix(m: Matrix): void {
    if (m.every((v, i) => v === this.matrix[i])) return;
    this.matrix = m;
    this.surface.transform(m);
  }

  /** Applies a further transform on top of the current one. */
  applyMatrix([a, b, c, d, e, f]: Matrix): void {
    const [A, B, CC, D, E, F] = this.matrix;
    this.setMatrix([
      A * a + CC * b, B * a + D * b,
      A * c + CC * d, B * c + D * d,
      A * e + CC * f + E, B * e + D * f + F,
    ]);
  }

  translate(x: number, y: number): void {
    this.applyMatrix([1, 0, 0, 1, x, y]);
  }

  rotate(angle: number): void {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    this.applyMatrix([cos, sin, -sin, cos, 0, 0]);
  }

  scale(x: number, y = x): void {
    this.applyMatrix([x, 0, 0, y, 0, 0]);
  }

  shearX(angle: number): void {
    this.applyMatrix([1, 0, Math.tan(angle), 1, 0, 0]);
  }

  shearY(angle: number): void {
    this.applyMatrix([1, Math.tan(angle), 0, 1, 0, 0]);
  }

  resetMatrix(): void {
    this.setMatrix(IDENTITY);
  }

  matrixText(): string {
    const [a, b, c, d, e, f] = this.matrix.map((v) => v.toFixed(4));
    return `${a}  ${c}  ${e}\n${b}  ${d}  ${f}\n`;
  }

  pushMatrix(): void {
    if (this.matrices.length >= MAX_STACK) throw new DrawingError("too many push() calls without pop()");
    this.matrices.push(this.matrix);
  }

  popMatrix(): void {
    const saved = this.matrices.pop();
    if (!saved) throw new DrawingError("pop() without push()");
    this.setMatrix(saved);
  }

  pushStyle(): void {
    if (this.styles.length >= MAX_STACK) throw new DrawingError("too many pushStyle() calls without popStyle()");
    this.styles.push(structuredClone(this.settings));
  }

  popStyle(): void {
    const saved = this.styles.pop();
    if (!saved) throw new DrawingError("popStyle() without pushStyle()");
    this.settings = saved;
  }

  // ---------- text ----------

  textSize(size: number): void {
    if (!(size > 0)) throw new DrawingError(`textSize(${size}) must be above 0`);
    this.settings.font = { ...this.settings.font, size };
    this.settings.leading = undefined;
  }

  textFont(font: Font, size = font.size): void {
    this.settings.font = { ...font };
    this.textSize(size);
  }

  textStyle(style: number): void {
    this.settings.font = { ...this.settings.font, bold: (style & 1) !== 0, italic: (style & 2) !== 0 };
  }

  textAlign(x: number, y: number = C.BASELINE): void {
    this.settings.alignX = x;
    this.settings.alignY = y;
  }

  textLeading(leading: number): void {
    this.settings.leading = leading;
  }

  textWidth(text: string): number {
    return Math.max(...text.split("\n").map((line) => this.surface.textWidth(line, this.settings.font)));
  }

  textAscent(): number {
    return this.settings.font.size * 0.8;
  }

  textDescent(): number {
    return this.settings.font.size * 0.2;
  }

  /** Writes text at a point; each line goes below the one before. */
  text(text: string, x: number, y: number): void {
    const { fill, font, alignX, alignY } = this.settings;
    if (fill === null) return;
    const leading = this.settings.leading ?? font.size * 1.25;
    const lines = text.split("\n");
    const above = alignY === C.CENTER ? ((lines.length - 1) * leading) / 2 : alignY === C.BOTTOM ? (lines.length - 1) * leading : 0;
    lines.forEach((line, i) => this.surface.text(line, x, y - above + i * leading, fill, font, alignX, alignY));
  }

  /** Writes text inside a box, breaking it between words. */
  textBox(text: string, a: number, b: number, c: number, d: number): void {
    const [x, y, w, h] = this.box(this.settings.rectMode, a, b, c, d);
    const { font, alignX, fill } = this.settings;
    if (fill === null) return;
    const leading = this.settings.leading ?? font.size * 1.25;
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(" ")) {
        const longer = line ? `${line} ${word}` : word;
        if (line && this.surface.textWidth(longer, font) > w) {
          lines.push(line);
          line = word;
        } else line = longer;
      }
      lines.push(line);
    }
    const left = alignX === C.CENTER ? x + w / 2 : alignX === C.RIGHT ? x + w : x;
    lines.slice(0, Math.max(0, Math.floor(h / leading))).forEach((line, i) =>
      this.surface.text(line, left, y + i * leading, fill, font, alignX, C.TOP),
    );
  }
}
