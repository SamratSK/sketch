// A surface that writes down every drawing call. Used by tests and the command line.
import { formatValue } from "../compiler/shared/op.ts";
import { BLENDS, blit, getPixel, newImage, type PImage, setPixel } from "./image.ts";
import type { Box, Font, Matrix, PathStep, Style, Surface } from "./surface.ts";

const color = (c: number | null) => (c === null ? "none" : formatValue("color", c));
const number = (v: number) => String(Math.round(v * 10000) / 10000 || 0);
const style = (s: Style) =>
  [color(s.fill), color(s.stroke), number(s.weight), s.cap === "round" ? "" : s.cap, s.join === "miter" ? "" : s.join]
    .filter(Boolean)
    .join(" ");

/**
 * Besides the log it keeps simple pixels, so that get() and set() work without a
 * browser: only clear, point, images and filled rectangles colour them.
 */
export class Recorder implements Surface {
  log: string[] = [];
  private canvas: PImage = newImage(100, 100, 0xffcccccc | 0);

  protected add(...parts: (string | number)[]): void {
    this.log.push(parts.map((p) => (typeof p === "number" ? number(p) : p)).join(" "));
  }

  size(width: number, height: number) {
    this.canvas = newImage(width, height, 0xffcccccc | 0);
    this.add("size", width, height);
  }
  transform(m: Matrix) {
    this.add("transform", ...m);
  }
  clear(c: number) {
    this.canvas.pixels.fill(c);
    this.add("clear", color(c));
  }
  point(x: number, y: number, c: number) {
    setPixel(this.canvas, x, y, c);
    this.add("point", x, y, color(c));
  }
  line(x1: number, y1: number, x2: number, y2: number, s: Style) {
    this.add("line", x1, y1, x2, y2, color(s.stroke), s.weight);
  }
  rect(x: number, y: number, w: number, h: number, s: Style) {
    if (s.fill !== null) {
      const right = Math.min(x + w, this.canvas.width);
      const bottom = Math.min(y + h, this.canvas.height);
      for (let j = Math.max(0, y); j < bottom; j++) {
        for (let i = Math.max(0, x); i < right; i++) setPixel(this.canvas, i, j, s.fill);
      }
    }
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
  image(img: PImage, source: Box, dest: Box, tint: number | null) {
    blit(img, source, this.canvas, dest.map(Math.round) as Box, BLENDS.BLEND);
    const note = tint === null ? [] : ["tinted"];
    this.add("image", `${img.width}x${img.height}`, ...source, ...dest, ...note);
  }
  getPixel(x: number, y: number) {
    return getPixel(this.canvas, x, y);
  }
  setPixel(x: number, y: number, c: number) {
    setPixel(this.canvas, x, y, c);
  }
  readPixels() {
    return this.canvas.pixels.slice();
  }
  writePixels(pixels: number[]) {
    this.canvas.pixels = pixels.slice(0, this.canvas.pixels.length);
  }
  clip(box: Box | null) {
    this.add("clip", ...(box ?? ["none"]));
  }
  blendMode(name: string) {
    this.add("blend", name);
  }
  /** There are no fonts here, so every character counts as 0.6 of the size. */
  textWidth(text: string, font: Font) {
    return text.length * font.size * 0.6;
  }
}
