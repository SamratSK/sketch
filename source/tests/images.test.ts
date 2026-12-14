// Images, pixels, filters, off-screen graphics and files.
import { expect, test } from "bun:test";
import { createEnv, RuntimeError } from "../compiler/vm/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { newImage } from "../runtime/image.ts";
import { Painter } from "../runtime/painter.ts";
import { Recorder } from "../runtime/recorder.ts";
import { start } from "../runtime/runner.ts";

function sketch(source: string, optimize = true) {
  const result = compile(source, { optimize });
  expect(result.diagnostics.items).toEqual([]);
  const recorder = new Recorder();
  let printed = "";
  const env = createEnv({ out: (t) => void (printed += t), painter: new Painter(recorder) });
  const photo = newImage(4, 2);
  photo.pixels.fill(0xffff0000 | 0);
  photo.pixels[1] = 0xff00ff00 | 0;
  env.files.images.set("photo.png", photo);
  env.files.data.set("names.txt", "ada\r\ngrace\n");
  const running = start(result.code!, env);
  return { running, log: () => recorder.log, printed, env };
}
const printed = (source: string) => {
  const a = sketch(source, false).printed;
  expect(sketch(source, true).printed).toBe(a);
  return a;
};

test("load an image and read it", () => {
  expect(printed(`PImage p = loadImage("photo.png"); println(p.width + " " + p.height + " " + p.pixels.length);
    println(p.get(0, 0)); println(p.get(1, 0)); println(p.get(99, 0)); PImage part = p.get(1, 0, 2, 2); println(part.width);
    p.set(0, 0, #0000FF); println(p.get(0, 0)); p.loadPixels(); p.pixels[1] = #FFFFFF; p.updatePixels(); println(p.get(1, 0));`))
    .toBe("4 2 8\n#FFFF0000\n#FF00FF00\n#00000000\n2\n#FF0000FF\n#FFFFFFFF\n");
});

test("draw images, with modes, size and tint", () => {
  const log = sketch(`PImage p = loadImage("photo.png"); image(p, 1, 2); imageMode(CENTER); image(p, 10, 10, 8, 4);
    tint(255, 128); image(p, 0, 0); noTint(); image(p, 0, 0);`).log();
  expect(log).toEqual([
    "image 4x2 0 0 4 2 1 2 4 2", "image 4x2 0 0 4 2 6 8 8 4", "image 4x2 0 0 4 2 -2 -1 4 2 tinted", "image 4x2 0 0 4 2 -2 -1 4 2",
  ]);
});

test("create, filter, mask, resize and copy images", () => {
  expect(printed(`PImage a = createImage(2, 1, RGB); a.set(0, 0, color(200, 100, 50)); PImage b = a.copy();
    a.filter(INVERT); println(a.get(0, 0)); println(b.get(0, 0)); b.filter(GRAY); println(b.get(0, 0));
    b.filter(THRESHOLD, 0.5); println(b.get(0, 0));
    PImage m = createImage(2, 1, RGB); m.set(0, 0, color(128)); a.mask(m); println(alpha(a.get(0, 0)));
    a.resize(4, 2); println(a.width + " " + a.height);
    PImage c = createImage(4, 4, ARGB); c.copy(a, 0, 0, 4, 2, 0, 0, 4, 4); println(c.get(0, 0) == a.get(0, 0));
    b.filter(BLUR); b.filter(POSTERIZE, 4); b.filter(ERODE); b.filter(DILATE); b.filter(OPAQUE); println(b.width);`))
    .toBe("#FF379BCD\n#FFC86432\n#FF7C7C7C\n#FF000000\n128.0\n4 2\ntrue\n2\n");
});

test("blend colours", () => {
  expect(printed(`println(blendColor(#646464, #323232, ADD)); println(blendColor(#646464, #323232, SUBTRACT));
    println(blendColor(#646464, #323232, DARKEST)); println(blendColor(#646464, #323232, MULTIPLY));
    println(blendColor(#646464, #323232, DIFFERENCE));`))
    .toBe("#FF969696\n#FF323232\n#FF323232\n#FF131313\n#FF323232\n");
});

test("the canvas pixels", () => {
  expect(printed(`size(3, 2); background(0); set(1, 0, #FF0000); println(get(1, 0)); println(get(0, 0));
    loadPixels(); println(pixels.length); pixels[5] = #00FF00; updatePixels(); println(get(2, 1));
    filter(INVERT); println(get(0, 0)); PImage all = get(); println(all.width);`))
    .toBe("#FFFF0000\n#FF000000\n6\n#FF00FF00\n#FFFFFFFF\n3\n");
});

test("off-screen graphics", () => {
  expect(printed(`PGraphics g = createGraphics(5, 5); g.beginDraw(); g.background(0); g.noStroke(); g.fill(255, 0, 0);
    g.rect(1, 1, 2, 2); g.endDraw(); println(g.width); println(g.get(1, 1)); println(g.get(4, 4)); image(g, 0, 0);
    println(get(2, 2));`)).toBe("5\n#FFFF0000\n#FF000000\n#FFFF0000\n");
});

test("clip and blend mode reach the surface", () => {
  const log = sketch("clip(1, 2, 3, 4); noClip(); blendMode(ADD); blendMode(BLEND);").log();
  expect(log).toEqual(["clip 1 2 3 4", "clip none", "blend lighter", "blend source-over"]);
});

test("text files", () => {
  const s = sketch(`String[] names = loadStrings("names.txt"); println(names.length + " " + names[1]);
    saveStrings("out.txt", append(names, "linus")); println(loadStrings("out.txt")[2]);
    PrintWriter w = createWriter("log.txt"); w.println("one"); w.print(2); w.flush(); w.close();
    BufferedReader r = createReader("log.txt"); println(r.readLine()); println(r.readLine()); println(r.readLine());
    byte[] raw = {65, 66}; saveBytes("b.bin", raw); println(loadBytes("b.bin")[1]);
    println(loadStrings("missing.txt") == null);`);
  expect(s.printed).toContain("2 grace\nlinus\none\n2\nnull\n66\n");
  expect(s.printed).toContain("true\n");
  expect(s.env.files.saved.map((f) => f.name)).toEqual(["out.txt", "log.txt", "b.bin"]);
});

test("save the canvas and frames", () => {
  const s = sketch(`void setup() { size(2, 2); } void draw() { saveFrame(); saveFrame("shot-##.png"); save("all.png"); }`);
  s.running.frame!();
  expect(s.env.files.saved.map((f) => f.name)).toEqual(["screen-0001.png", "shot-01.png", "all.png"]);
});

test.each([
  'PImage p = loadImage("nope.png");',
  "createImage(-1, 5, RGB);",
  "createImage(100000, 100000, RGB);",
  "pixels[0] = 0xFF;".replace("0xFF", "#000000"),
  "PImage p; image(p, 0, 0);",
  'PImage p = loadImage("photo.png"); p.mask(createImage(1, 1, RGB));',
])("runtime error: %s", (source) => expect(() => sketch(source)).toThrow(RuntimeError));
