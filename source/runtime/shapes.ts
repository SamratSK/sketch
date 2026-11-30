// Turns curves and beginShape() vertex lists into outlines.
import { CONSTANTS as C } from "./constants.ts";
import type { PathStep } from "./surface.ts";

export type Vertex =
  | { kind: "corner"; x: number; y: number }
  | { kind: "curve"; x: number; y: number } // a point of a smooth Catmull-Rom curve
  | { kind: "quadratic"; control: [number, number]; x: number; y: number }
  | { kind: "bezier"; control: [number, number, number, number]; x: number; y: number };

type Point = [number, number];

/** The Bezier form of the curve segment from b to c, shaped by a and d. */
export function curveSegment(a: Point, b: Point, c: Point, d: Point, tightness: number): PathStep {
  const s = (1 - tightness) / 6;
  return [
    "C",
    b[0] + (c[0] - a[0]) * s, b[1] + (c[1] - a[1]) * s,
    c[0] - (d[0] - b[0]) * s, c[1] - (d[1] - b[1]) * s,
    c[0], c[1],
  ];
}

/** One outline made from a list of vertices. */
export function outline(vertices: Vertex[], close: boolean, tightness: number): PathStep[] {
  const steps: PathStep[] = [];
  let curve: Point[] = []; // the last few curveVertex points
  for (const v of vertices) {
    if (v.kind === "curve") {
      curve.push([v.x, v.y]);
      if (curve.length === 4) {
        const [a, b, c, d] = curve as [Point, Point, Point, Point];
        if (steps.length === 0) steps.push(["M", ...b]);
        steps.push(curveSegment(a, b, c, d, tightness));
        curve.shift();
      }
      continue;
    }
    curve = [];
    if (steps.length === 0) steps.push(["M", v.x, v.y]);
    else if (v.kind === "corner") steps.push(["L", v.x, v.y]);
    else if (v.kind === "quadratic") steps.push(["Q", ...v.control, v.x, v.y]);
    else steps.push(["C", ...v.control, v.x, v.y]);
  }
  if (close && steps.length > 0) steps.push(["Z"]);
  return steps;
}

/** The separate triangles, quads or lines a beginShape(kind) list stands for. */
export function pieces(kind: number, points: Point[]): { corners: Point[]; closed: boolean }[] {
  const groups: Point[][] = [];
  const each = (size: number, step: number, order: (p: Point[]) => Point[] = (p) => p) => {
    for (let i = 0; i + size <= points.length; i += step) groups.push(order(points.slice(i, i + size)));
  };
  if (kind === C.LINES) each(2, 2);
  else if (kind === C.TRIANGLES) each(3, 3);
  else if (kind === C.TRIANGLE_STRIP) each(3, 1);
  else if (kind === C.TRIANGLE_FAN) {
    for (let i = 1; i + 1 < points.length; i++) groups.push([points[0]!, points[i]!, points[i + 1]!]);
  } else if (kind === C.QUADS) each(4, 4);
  else if (kind === C.QUAD_STRIP) each(4, 2, ([a, b, c, d]) => [a!, b!, d!, c!]);
  return groups.map((corners) => ({ corners, closed: kind !== C.LINES }));
}

export function polygon(corners: Point[], closed: boolean): PathStep[] {
  const steps = corners.map(([x, y], i): PathStep => [i === 0 ? "M" : "L", x, y]);
  if (closed) steps.push(["Z"]);
  return steps;
}

/** A rectangle with rounded corners: radii are top-left, top-right, bottom-right, bottom-left. */
export function roundedRect(x: number, y: number, w: number, h: number, radii: number[]): PathStep[] {
  const [a, b, c, d] = radii.map((r) => Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2))) as [
    number, number, number, number,
  ];
  return [
    ["M", x + a, y], ["L", x + w - b, y], ["Q", x + w, y, x + w, y + b],
    ["L", x + w, y + h - c], ["Q", x + w, y + h, x + w - c, y + h],
    ["L", x + d, y + h], ["Q", x, y + h, x, y + h - d],
    ["L", x, y + a], ["Q", x, y, x + a, y], ["Z"],
  ];
}

// ---------- points and slopes along curves ----------

export function bezierPoint(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

export function bezierTangent(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return 3 * (u * u * (b - a) + 2 * u * t * (c - b) + t * t * (d - c));
}

/** The Bezier control values of one dimension of a curve segment from b to c. */
const controls = (a: number, b: number, c: number, d: number, tightness: number) =>
  [b, b + ((c - a) * (1 - tightness)) / 6, c - ((d - b) * (1 - tightness)) / 6, c] as const;

export function curvePoint(a: number, b: number, c: number, d: number, t: number, tightness = 0): number {
  return bezierPoint(...controls(a, b, c, d, tightness), t);
}

export function curveTangent(a: number, b: number, c: number, d: number, t: number, tightness = 0): number {
  return bezierTangent(...controls(a, b, c, d, tightness), t);
}
