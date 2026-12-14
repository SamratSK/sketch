import { expect, test } from "bun:test";
import { createEnv } from "../compiler/vm/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { RuntimeError } from "../compiler/vm/vm.ts";
import { Painter } from "../runtime/painter.ts";
import { Recorder } from "../runtime/recorder.ts";
import { start } from "../runtime/runner.ts";

/** Runs a sketch for some frames and returns every drawing call it made. */
function draw(source: string, optimize: boolean, frames: number): string[] {
  const result = compile(source, { optimize });
  expect(result.diagnostics.items).toEqual([]);
  const recorder = new Recorder();
  const sketch = start(result.code!, createEnv({ out: () => {}, painter: new Painter(recorder) }));
  for (let i = 0; i < frames; i++) sketch.frame?.();
  return recorder.log;
}

test("point uses the stroke colour on one pixel", () => {
  expect(draw("size(20,20); background(0); stroke(#FF0000); point(10.7,10);", true, 0)).toEqual([
    "size 20 20", "clear #FF000000", "point 10 10 #FFFF0000",
  ]);
});

test("circle is an ellipse, channels clamp, noStroke removes the outline", () => {
  expect(draw("noStroke(); fill(0,300,0); circle(5,5,4);", true, 0)).toEqual(["ellipse 5 5 4 4 #FF00FF00 none 1"]);
});

test("defaults are white fill, black outline, weight 1", () => {
  expect(draw("rect(1,2,3,4); line(0,0,5,5); strokeWeight(4); point(2,2);", true, 0)).toEqual([
    "rect 1 2 3 4 #FFFFFFFF #FF000000 1",
    "line 0 0 5 5 #FF000000 1",
    "ellipse 2 2 4 4 #FF000000 none 1",
  ]);
});

test("draw runs each frame and globals persist", () => {
  const log = draw("float x; void setup() { noStroke(); } void draw() { rect(x,0,2,2); x = x + 4; }", true, 3);
  expect(log.at(-1)).toBe("rect 8 0 2 2 #FFFFFFFF none 1");
});

test.each(["size(0,0);", "size(100000,10);", "strokeWeight(-1);"])("runtime error: %s", (source) => {
  expect(() => draw(source, true, 0)).toThrow(RuntimeError);
});

test.each(["bounce", "mandelbrot"])(
  "%s draws the same with and without optimization",
  async (name) => {
    const source = await Bun.file(`testcases/examples/${name}.sk`).text();
    const plain = draw(source, false, 3);
    expect(plain.length).toBeGreaterThan(2);
    expect(draw(source, true, 3)).toEqual(plain);
  },
  60000,
);
