// Images, canvas pixels, off-screen graphics and files.
import {
  asBytes, asText, lines, MAX_SAVED, type Reader, type SavedFile, type Writer,
} from "../../runtime/files.ts";
import {
  applyFilter, blendColor, BLENDS, blit, copyImage, FILTERS, getPixel, ImageError, mask, newImage, type PImage,
  region, resizeImage, setPixel,
} from "../../runtime/image.ts";
import { DrawingError, type Graphics, Painter } from "../../runtime/painter.ts";
import type { Pos } from "../shared/diagnostics.ts";
import { type Env, RuntimeError } from "../vm/env.ts";
import { formatValue } from "../shared/op.ts";
import type { Type } from "../shared/types.ts";
import { constant, define, method, property, variable, group } from "./registry.ts";

group("Images and pixels");

for (const [name, value] of Object.entries({ ...FILTERS, ...BLENDS, ARGB: 2, ALPHA: 4 })) constant(name, "int", value);

/** Runs an image operation, turning its complaints into runtime errors. */
function attempt<T>(pos: Pos, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof ImageError || error instanceof DrawingError) throw new RuntimeError(error.message, pos);
    throw error;
  }
}

function image(value: PImage | null, pos: Pos): PImage {
  if (value === null) throw new RuntimeError("the image is null", pos);
  return value;
}

function save(env: Env, file: SavedFile, pos: Pos): void {
  if (env.files.saved.length >= MAX_SAVED) throw new RuntimeError(`a sketch may save at most ${MAX_SAVED} files`, pos);
  env.files.saved.push(file);
  if (typeof file.content === "string" || Array.isArray(file.content)) env.files.data.set(file.name, file.content);
  env.files.onSave(file);
}

// ---------- making images ----------

define("createImage", ["int", "int", "int"], "PImage", (_, [w, h], pos) => attempt(pos, () => newImage(w, h)));
for (const name of ["loadImage", "requestImage"]) {
  define(name, ["String"], "PImage", (env, [file], pos) => {
    const found = env.files.images.get(file);
    if (!found) throw new RuntimeError(`there is no image '${file}'; add it with the Files button`, pos);
    return copyImage(found);
  });
}

// ---------- operations on an image, and the same on the canvas ----------

type Run = (target: PImage, args: any[], pos: Pos, env: Env) => unknown;

/**
 * Defines an operation as a method of PImage and as a plain function on the
 * canvas. On the canvas the pixels are read first and written back afterwards.
 */
function both(name: string, params: Type[], result: Type, changes: boolean, run: Run): void {
  method("PImage", name, params, result, (env, [img, ...args], pos) => attempt(pos, () => run(img, args, pos, env)));
  define(name, params, result, (env, args, pos) =>
    attempt(pos, () => {
      const canvas = env.painter.snapshot();
      const value = run(canvas, args, pos, env);
      if (changes) env.painter.restore(canvas);
      return value;
    }), true);
}

// get and set are common enough to avoid copying the whole canvas.
method("PImage", "get", ["int", "int"], "color", (_, [img, x, y]) => getPixel(img, x, y));
define("get", ["int", "int"], "color", (env, [x, y]) => env.painter.surface.getPixel(x, y), true);
method("PImage", "set", ["int", "int", "color"], "void", (_, [img, x, y, c]) => setPixel(img, x, y, c));
define("set", ["int", "int", "color"], "void", (env, [x, y, c]) => env.painter.surface.setPixel(x, y, c), true);

both("get", [], "PImage", false, (img) => copyImage(img));
both("get", ["int", "int", "int", "int"], "PImage", false, (img, [x, y, w, h]) => region(img, x, y, w, h));
both("set", ["int", "int", "PImage"], "void", true, (img, [x, y, src], pos) => {
  const from = image(src, pos);
  blit(from, [0, 0, from.width, from.height], img, [x, y, from.width, from.height], BLENDS.REPLACE);
});
both("filter", ["int"], "void", true, (img, [kind]) => applyFilter(img, kind));
both("filter", ["int", "float"], "void", true, (img, [kind, amount]) => applyFilter(img, kind, amount));

const EIGHT: Type[] = Array(8).fill("int");
both("copy", EIGHT, "void", true, (img, a) =>
  blit(img, [a[0], a[1], a[2], a[3]], img, [a[4], a[5], a[6], a[7]], BLENDS.REPLACE),
);
both("copy", ["PImage", ...EIGHT], "void", true, (img, [src, ...a], pos) =>
  blit(image(src, pos), [a[0], a[1], a[2], a[3]], img, [a[4], a[5], a[6], a[7]], BLENDS.REPLACE),
);
both("blend", [...EIGHT, "int"], "void", true, (img, a) =>
  blit(img, [a[0], a[1], a[2], a[3]], img, [a[4], a[5], a[6], a[7]], a[8]),
);
both("blend", ["PImage", ...EIGHT, "int"], "void", true, (img, [src, ...a], pos) =>
  blit(image(src, pos), [a[0], a[1], a[2], a[3]], img, [a[4], a[5], a[6], a[7]], a[8]),
);
define("blendColor", ["color", "color", "int"], "color", (_, [a, b, mode]) => blendColor(a, b, mode));

method("PImage", "copy", [], "PImage", (_, [img]) => copyImage(img));
method("PImage", "mask", ["PImage"], "void", (_, [img, m], pos) => attempt(pos, () => mask(img, image(m, pos).pixels)));
method("PImage", "mask", ["int[]"], "void", (_, [img, m], pos) => attempt(pos, () => mask(img, m ?? [])));
method("PImage", "resize", ["int", "int"], "void", (_, [img, w, h], pos) => attempt(pos, () => resizeImage(img, w, h)));
method("PImage", "loadPixels", [], "void", () => {}); // an image's pixels are always there
method("PImage", "updatePixels", [], "void", (_, [img]) => void img.version++);
method("PImage", "save", ["String"], "void", (env, [img, name], pos) => save(env, { name, content: copyImage(img) }, pos));

property("PImage", "width", "int", (img) => img.width);
property("PImage", "height", "int", (img) => img.height);
property("PImage", "pixels", "color[]", (img) => img.pixels);

define("loadPixels", [], "void", (env) => void (env.painter.pixels = env.painter.surface.readPixels()), true);
define("updatePixels", [], "void", (env, _, pos) => {
  if (!env.painter.pixels) throw new RuntimeError("call loadPixels() before updatePixels()", pos);
  env.painter.surface.writePixels(env.painter.pixels);
}, true);
variable("pixels", "color[]", (env) => env.painter.pixels, true);

// ---------- saving pictures ----------
group("Saving pictures");

define("save", ["String"], "void", (env, [name], pos) => save(env, { name, content: env.painter.snapshot() }, pos), true);
function saveFrame(env: Env, pattern: string, pos: Pos): void {
  const name = pattern.replace(/#+/, (marks) => String(env.control.frameCount).padStart(marks.length, "0"));
  save(env, { name, content: env.painter.snapshot() }, pos);
}
define("saveFrame", [], "void", (env, _, pos) => saveFrame(env, "screen-####.png", pos), true);
define("saveFrame", ["String"], "void", (env, [name], pos) => saveFrame(env, name, pos), true);

// ---------- off-screen graphics ----------
group("Off-screen graphics");

define("createGraphics", ["int", "int"], "PGraphics", (env, [w, h], pos) =>
  attempt(pos, () => {
    const img = newImage(w, h);
    const painter = new Painter(env.host.createSurface());
    painter.size(w, h);
    painter.surface.writePixels(img.pixels); // starts see-through
    return Object.assign(img, { painter }) as Graphics;
  }), true,
);
method("PGraphics", "beginDraw", [], "void", (_, [g]) => g.painter.beginFrame());
method("PGraphics", "endDraw", [], "void", (_, [g]) => {
  g.pixels = g.painter.surface.readPixels();
  g.version++;
});

// ---------- text and byte files ----------
group("Files");

/** Like Processing, a missing file gives null and a message. */
function open(env: Env, name: string): string | number[] | undefined {
  const content = env.files.data.get(name);
  if (content === undefined) env.out(`the file "${name}" is missing; add it with the Files button\n`);
  return content;
}
define("loadStrings", ["String"], "String[]", (env, [name]) => {
  const content = open(env, name);
  return content === undefined ? null : lines(asText(content));
});
define("saveStrings", ["String", "String[]"], "void", (env, [name, list], pos) =>
  save(env, { name, content: (list ?? []).map((s: string | null) => `${s}\n`).join("") }, pos),
);
define("loadBytes", ["String"], "byte[]", (env, [name]) => {
  const content = open(env, name);
  return content === undefined ? null : asBytes(content);
});
define("saveBytes", ["String", "byte[]"], "void", (env, [name, bytes], pos) =>
  save(env, { name, content: (bytes ?? []).slice() }, pos),
);

define("createWriter", ["String"], "PrintWriter", (_, [name]): Writer => ({ name, text: "", closed: false }));
for (const [name, end] of [["print", ""], ["println", "\n"]] as const) {
  method("PrintWriter", name, ["any"], "void", (_, [w, v], pos, fn) => {
    if (w.text.length > 5_000_000) throw new RuntimeError("the file is too large", pos);
    w.text += formatValue(fn.params[1]!, v) + end;
  });
}
method("PrintWriter", "println", [], "void", (_, [w]) => void (w.text += "\n"));
method("PrintWriter", "flush", [], "void", () => {});
method("PrintWriter", "close", [], "void", (env, [w], pos) => {
  if (!w.closed) save(env, { name: w.name, content: w.text }, pos);
  w.closed = true;
});

define("createReader", ["String"], "BufferedReader", (env, [name]): Reader | null => {
  const content = open(env, name);
  return content === undefined ? null : { lines: lines(asText(content)), next: 0 };
});
method("BufferedReader", "readLine", [], "String", (_, [r]) => (r.next < r.lines.length ? r.lines[r.next++] : null));
method("BufferedReader", "close", [], "void", () => {});
