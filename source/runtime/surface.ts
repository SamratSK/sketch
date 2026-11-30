/**
 * What a drawing target must be able to do. Colours are signed 32-bit ARGB
 * numbers; a null fill or stroke means "do not draw that part".
 * A surface starts 100x100 gray with no transform, and size() resets it.
 */
import type { PImage } from "./image.ts";

export type Style = {
  fill: number | null;
  stroke: number | null;
  weight: number;
  cap: "round" | "butt" | "square";
  join: "miter" | "bevel" | "round";
};

/** One step of an outline: move, line, quadratic curve, cubic curve or close. */
export type PathStep =
  | ["M" | "L", number, number]
  | ["Q", number, number, number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

export type Font = { family: string; size: number; bold: boolean; italic: boolean };

export type Matrix = [number, number, number, number, number, number];

export type Box = [number, number, number, number]; // x, y, width, height

export interface Surface {
  size(width: number, height: number): void;
  /** Replaces the transform; the six numbers are as in the canvas setTransform. */
  transform(m: Matrix): void;
  clear(color: number): void;
  point(x: number, y: number, color: number): void;
  line(x1: number, y1: number, x2: number, y2: number, style: Style): void;
  rect(x: number, y: number, w: number, h: number, style: Style): void;
  ellipse(cx: number, cy: number, w: number, h: number, style: Style): void;
  /** Part of an ellipse; `mode` is OPEN (1), CHORD (2), PIE (3) or 0 for the default. */
  arc(cx: number, cy: number, w: number, h: number, start: number, stop: number, mode: number, style: Style): void;
  path(steps: PathStep[], style: Style): void;
  /** `alignX` and `alignY` are the Processing constants LEFT, CENTER, TOP... */
  text(text: string, x: number, y: number, color: number, font: Font, alignX: number, alignY: number): void;
  textWidth(text: string, font: Font): number;
  /** Draws a box of an image onto a box of this surface. */
  image(img: PImage, source: Box, dest: Box, tint: number | null): void;
  getPixel(x: number, y: number): number;
  setPixel(x: number, y: number, color: number): void;
  readPixels(): number[]; // all pixels, row by row
  writePixels(pixels: number[]): void;
  clip(box: Box | null): void;
  /** A canvas composite operation such as "lighter" or "source-over". */
  blendMode(name: string): void;
}
