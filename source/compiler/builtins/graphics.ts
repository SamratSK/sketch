// Drawing: shapes, style, transforms, colour and text.
import { lerpColor } from "../../runtime/color.ts";
import { CONSTANTS } from "../../runtime/constants.ts";
import { DrawingError, type Painter } from "../../runtime/painter.ts";
import type { PImage } from "../../runtime/image.ts";
import { bezierPoint, bezierTangent, curvePoint, curveTangent } from "../../runtime/shapes.ts";
import type { Pos } from "../shared/diagnostics.ts";
import { type Env, RuntimeError } from "../vm/env.ts";
import { formatValue } from "../shared/op.ts";
import type { Type } from "../shared/types.ts";
import { constant, define, method, variable, group } from "./registry.ts";

group("Canvas");

for (const [name, value] of Object.entries(CONSTANTS)) constant(name, name === "CODED" ? "char" : "int", value);

const floats = (count: number): Type[] => Array(count).fill("float");

/**
 * A drawing command, for the canvas and as a method of a graphics buffer.
 * Mistakes the painter finds become runtime errors.
 */
function draws(name: string, params: Type[], run: (p: Painter, args: any[], env: Env) => void): void {
  const guarded = (painter: Painter, args: any[], env: Env, pos: Pos) => {
    try {
      run(painter, args, env);
    } catch (error) {
      if (error instanceof DrawingError) throw new RuntimeError(error.message, pos);
      throw error;
    }
  };
  define(name, params, "void", (env, args, pos) => guarded(env.painter, args, env, pos), true);
  method("PGraphics", name, params, "void", (env, [g, ...args], pos) => guarded(g.painter, args, env, pos));
}

/** A question about the drawing that returns a value. */
function asks(name: string, params: Type[], result: Type, answer: (p: Painter, args: any[]) => unknown): void {
  define(name, params, result, (env, args) => answer(env.painter, args), true);
}

// ---------- canvas ----------

define("size", ["int", "int"], "void", (env, [w, h], pos) => {
  if (w < 1 || h < 1 || w > 4096 || h > 4096) throw new RuntimeError(`size(${w}, ${h}) is outside 1 to 4096`, pos);
  env.painter.size(w, h);
}, true);
variable("width", "int", (env) => env.painter.width, true);
variable("height", "int", (env) => env.painter.height, true);

// ---------- colour and style ----------
group("Colour and style");

// background, fill and stroke accept a gray level, three channels or a colour,
// each with an optional transparency.
for (const name of ["background", "fill", "stroke"] as const) {
  draws(name, floats(1), (p, [v]) => p[name](p.color([v])));
  draws(name, floats(2), (p, [v, a]) => p[name](p.color([v], a)));
  draws(name, floats(3), (p, [a, b, c]) => p[name](p.color([a, b, c])));
  draws(name, floats(4), (p, [a, b, c, d]) => p[name](p.color([a, b, c], d)));
  draws(name, ["color"], (p, [c]) => p[name](c));
  draws(name, ["color", "float"], (p, [c, a]) => p[name]((c & 0x00ffffff) | (p.color([0], a) & (0xff000000 | 0))));
}
draws("clear", [], (p) => p.background(p.color([0])));
draws("noFill", [], (p) => p.fill(null));
draws("noStroke", [], (p) => p.stroke(null));
draws("strokeWeight", floats(1), (p, [w]) => p.strokeWeight(w));
draws("strokeCap", ["int"], (p, [k]) => p.strokeCap(k));
draws("strokeJoin", ["int"], (p, [k]) => p.strokeJoin(k));
draws("rectMode", ["int"], (p, [m]) => p.rectMode(m));
draws("ellipseMode", ["int"], (p, [m]) => p.ellipseMode(m));
draws("colorMode", ["int"], (p, [m]) => p.colorMode(m));
draws("colorMode", ["int", "float"], (p, [m, a]) => p.colorMode(m, [a]));
draws("colorMode", ["int", "float", "float", "float"], (p, [m, ...max]) => p.colorMode(m, max));
draws("colorMode", ["int", "float", "float", "float", "float"], (p, [m, ...max]) => p.colorMode(m, max));

define("color", floats(1), "color", (env, [v]) => env.painter.color([v]));
define("color", floats(2), "color", (env, [v, a]) => env.painter.color([v], a));
define("color", floats(3), "color", (env, [a, b, c]) => env.painter.color([a, b, c]));
define("color", floats(4), "color", (env, [a, b, c, d]) => env.painter.color([a, b, c], d));
define("color", ["color", "float"], "color", (env, [c, a]) =>
  (c & 0x00ffffff) | (env.painter.color([0], a) & (0xff000000 | 0)),
);
for (const part of ["red", "green", "blue", "alpha", "hue", "saturation", "brightness"] as const) {
  asks(part, ["color"], "float", (p, [c]) => Math.fround(p.part(c, part)));
}
define("lerpColor", ["color", "color", "float"], "color", (_, [a, b, t]) => lerpColor(a, b, t));

// ---------- shapes ----------
group("Shapes");

draws("point", floats(2), (p, [x, y]) => p.point(x, y));
draws("line", floats(4), (p, [a, b, c, d]) => p.line(a, b, c, d));
draws("rect", floats(4), (p, [a, b, c, d]) => p.rect(a, b, c, d));
draws("rect", floats(5), (p, [a, b, c, d, r]) => p.rect(a, b, c, d, [r, r, r, r]));
draws("rect", floats(8), (p, [a, b, c, d, ...radii]) => p.rect(a, b, c, d, radii));
draws("square", floats(3), (p, [x, y, s]) => p.rect(x, y, s, s));
draws("circle", floats(3), (p, [x, y, d]) => p.ellipse(x, y, d, d));
draws("ellipse", floats(4), (p, [a, b, c, d]) => p.ellipse(a, b, c, d));
draws("arc", floats(6), (p, [a, b, c, d, from, to]) => p.arc(a, b, c, d, from, to));
draws("arc", [...floats(6), "int"], (p, [a, b, c, d, from, to, mode]) => p.arc(a, b, c, d, from, to, mode));
draws("triangle", floats(6), (p, [a, b, c, d, e, f]) => p.polygon([[a, b], [c, d], [e, f]]));
draws("quad", floats(8), (p, [a, b, c, d, e, f, g, h]) => p.polygon([[a, b], [c, d], [e, f], [g, h]]));

draws("bezier", floats(8), (p, args) => p.bezier(args));
draws("curve", floats(8), (p, args) => p.curve(args));
draws("curveTightness", floats(1), (p, [t]) => p.curveTightness(t));
// The canvas draws curves smoothly by itself, so the detail settings do nothing.
draws("bezierDetail", ["int"], () => {});
draws("curveDetail", ["int"], () => {});
for (const [name, compute] of [
  ["bezierPoint", bezierPoint], ["bezierTangent", bezierTangent],
  ["curvePoint", curvePoint], ["curveTangent", curveTangent],
] as const) {
  define(name, floats(5), "float", (_, [a, b, c, d, t]) => Math.fround(compute(a, b, c, d, t)));
}

draws("beginShape", [], (p) => p.beginShape());
draws("beginShape", ["int"], (p, [kind]) => p.beginShape(kind));
draws("endShape", [], (p) => p.endShape());
draws("endShape", ["int"], (p, [mode]) => p.endShape(mode));
draws("vertex", floats(2), (p, [x, y]) => p.vertex({ kind: "corner", x, y }));
draws("curveVertex", floats(2), (p, [x, y]) => p.vertex({ kind: "curve", x, y }));
draws("quadraticVertex", floats(4), (p, [cx, cy, x, y]) => p.vertex({ kind: "quadratic", control: [cx, cy], x, y }));
draws("bezierVertex", floats(6), (p, [a, b, c, d, x, y]) => p.vertex({ kind: "bezier", control: [a, b, c, d], x, y }));
draws("beginContour", [], (p) => p.beginContour());
draws("endContour", [], (p) => p.endContour());

// ---------- transforms ----------
group("Transforms");

draws("translate", floats(2), (p, [x, y]) => p.translate(x, y));
draws("rotate", floats(1), (p, [a]) => p.rotate(a));
draws("scale", floats(1), (p, [s]) => p.scale(s));
draws("scale", floats(2), (p, [x, y]) => p.scale(x, y));
draws("shearX", floats(1), (p, [a]) => p.shearX(a));
draws("shearY", floats(1), (p, [a]) => p.shearY(a));
// Processing lists a matrix row by row: x' = a x + b y + c, y' = d x + e y + f.
draws("applyMatrix", floats(6), (p, [a, b, c, d, e, f]) => p.applyMatrix([a, d, b, e, c, f]));
draws("resetMatrix", [], (p) => p.resetMatrix());
draws("printMatrix", [], (p, _, env) => env.out(p.matrixText()));
draws("push", [], (p) => (p.pushMatrix(), p.pushStyle()));
draws("pop", [], (p) => (p.popMatrix(), p.popStyle()));
draws("pushMatrix", [], (p) => p.pushMatrix());
draws("popMatrix", [], (p) => p.popMatrix());
draws("pushStyle", [], (p) => p.pushStyle());
draws("popStyle", [], (p) => p.popStyle());
draws("smooth", [], () => {});
draws("noSmooth", [], () => {});

// ---------- images ----------
group("Images and pixels");

const some = (img: unknown) => {
  if (img === null) throw new DrawingError("the image is null");
  return img as PImage;
};
draws("image", ["PImage", ...floats(2)], (p, [img, x, y]) => p.image(some(img), x, y));
draws("image", ["PImage", ...floats(4)], (p, [img, x, y, w, h]) => p.image(some(img), x, y, w, h));
draws("image", ["PImage", ...floats(4), "int", "int", "int", "int"], (p, [img, x, y, w, h, u1, v1, u2, v2]) =>
  p.image(some(img), x, y, w, h, [u1, v1, u2 - u1, v2 - v1]),
);
draws("imageMode", ["int"], (p, [m]) => p.imageMode(m));
draws("tint", floats(1), (p, [v]) => p.tint(p.color([v])));
draws("tint", floats(2), (p, [v, a]) => p.tint(p.color([v], a)));
draws("tint", floats(3), (p, [a, b, c]) => p.tint(p.color([a, b, c])));
draws("tint", floats(4), (p, [a, b, c, d]) => p.tint(p.color([a, b, c], d)));
draws("tint", ["color"], (p, [c]) => p.tint(c));
draws("tint", ["color", "float"], (p, [c, a]) => p.tint((c & 0x00ffffff) | (p.color([0], a) & (0xff000000 | 0))));
draws("noTint", [], (p) => p.tint(null));
draws("blendMode", ["int"], (p, [m]) => p.blendMode(m));
draws("clip", floats(4), (p, [a, b, c, d]) => p.clip(a, b, c, d));
draws("noClip", [], (p) => p.noClip());

// ---------- text ----------
group("Text and fonts");

for (const type of ["String", "int", "char", "float"] as Type[]) {
  // Processing shows at most three decimals of a float.
  const show = (v: any) =>
    type === "float" ? formatValue("float", Math.fround(Math.round(v * 1000) / 1000)) : v === null ? "null" : formatValue(type, v);
  draws("text", [type, ...floats(2)], (p, [v, x, y]) => p.text(show(v), x, y));
  draws("text", [type, ...floats(4)], (p, [v, a, b, c, d]) => p.textBox(show(v), a, b, c, d));
}
draws("textSize", floats(1), (p, [s]) => p.textSize(s));
draws("textAlign", ["int"], (p, [x]) => p.textAlign(x));
draws("textAlign", ["int", "int"], (p, [x, y]) => p.textAlign(x, y));
draws("textStyle", ["int"], (p, [s]) => p.textStyle(s));
draws("textLeading", floats(1), (p, [l]) => p.textLeading(l));
asks("textWidth", ["String"], "float", (p, [s]) => Math.fround(p.textWidth(s ?? "null")));
asks("textWidth", ["char"], "float", (p, [c]) => Math.fround(p.textWidth(String.fromCharCode(c))));
asks("textAscent", [], "float", (p) => Math.fround(p.textAscent()));
asks("textDescent", [], "float", (p) => Math.fround(p.textDescent()));

const font = (family: string | null, size: number) => ({ family: family ?? "sans-serif", size, bold: false, italic: false });
define("createFont", ["String", "float"], "PFont", (_, [name, size]) => font(name, size));
define("loadFont", ["String"], "PFont", (_, [name]) => font(name, 12));
draws("textFont", ["PFont"], (p, [f], env) => p.textFont(f));
draws("textFont", ["PFont", "float"], (p, [f, size]) => p.textFont(f, size));
