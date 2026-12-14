// Every example on the web page compiles, runs, and draws the same with and
// without optimization.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { createEnv } from "../compiler/vm/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { newImage } from "../runtime/image.ts";
import { Painter } from "../runtime/painter.ts";
import { Random } from "../runtime/random.ts";
import { Recorder } from "../runtime/recorder.ts";
import { start } from "../runtime/runner.ts";
import { EXAMPLES } from "../web/examples.ts";

function draw(source: string, optimize: boolean): string[] {
  const result = compile(source, { optimize });
  expect(result.diagnostics.items).toEqual([]);
  const recorder = new Recorder();
  const env = createEnv({ out: () => {}, painter: new Painter(recorder), random: new Random(1) });
  env.files.images.set("leaf.webp", newImage(60, 80, 0xff4caf7c | 0));
  const sketch = start(result.code!, env);
  sketch.frame?.();
  sketch.event({ type: "mousedown", x: 40, y: 40, button: 0 });
  sketch.event({ type: "mousemove", x: 90, y: 60, button: 0 });
  sketch.frame?.();
  sketch.event({ type: "mouseup", x: 90, y: 60, button: 0 });
  sketch.event({ type: "wheel", amount: 1 });
  sketch.event({ type: "keydown", key: "2" });
  sketch.frame?.();
  return recorder.log;
}

const files = readdirSync("testcases/examples").filter((f) => f.endsWith(".sk"));

test.each(files)(
  "example %s",
  (name) => {
    const source = readFileSync(`testcases/examples/${name}`, "utf8");
    const plain = draw(source, false);
    expect(plain.length).toBeGreaterThan(2);
    expect(draw(source, true)).toEqual(plain);
  },
  60000,
);

test("every example file is offered on the page", async () => {
  const offered = await Promise.all(EXAMPLES.map(async (e) => e.source.trim()));
  for (const name of files) expect(offered).toContain(readFileSync(`testcases/examples/${name}`, "utf8").trim());
});
