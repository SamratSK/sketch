// Drawing, transforms, colour, text, timing, mouse and keyboard.
import { expect, test } from "bun:test";
import { createEnv, RuntimeError } from "../compiler/vm/env.ts";
import { compile } from "../compiler/pipeline.ts";
import { Painter } from "../runtime/painter.ts";
import { Recorder } from "../runtime/recorder.ts";
import { start } from "../runtime/runner.ts";

function sketch(source: string, optimize = true) {
  const result = compile(source, { optimize });
  expect(result.diagnostics.items).toEqual([]);
  const recorder = new Recorder();
  let printed = "";
  const env = createEnv({ out: (t) => void (printed += t), painter: new Painter(recorder) });
  const running = start(result.code!, env);
  return { running, log: () => recorder.log, printed: () => printed, env };
}
const drawn = (source: string) => sketch("noStroke();\n" + source).log();
const printed = (source: string) => sketch(source).printed();
const WHITE = "#FFFFFFFF none 1";

test("shape modes change how numbers are read", () => {
  expect(drawn("rectMode(CENTER); rect(10,10,4,6); rectMode(CORNERS); rect(2,3,10,9); rectMode(RADIUS); rect(5,5,2,1);")).toEqual([
    `rect 8 7 4 6 ${WHITE}`, `rect 2 3 8 6 ${WHITE}`, `rect 3 4 4 2 ${WHITE}`,
  ]);
  expect(drawn("ellipseMode(CORNER); ellipse(0,0,10,20); ellipseMode(RADIUS); circle(5,5,2); square(1,1,3);")).toEqual([
    `ellipse 5 10 10 20 ${WHITE}`, `ellipse 5 5 4 4 ${WHITE}`, `rect 1 1 3 3 ${WHITE}`,
  ]);
});

test("triangle, quad, arc, rounded rect and curves", () => {
  expect(drawn("triangle(0,0,10,0,0,10); quad(0,0,1,0,1,1,0,1);")).toEqual([
    `path M 0 0 L 10 0 L 0 10 Z ${WHITE}`, `path M 0 0 L 1 0 L 1 1 L 0 1 Z ${WHITE}`,
  ]);
  expect(drawn("arc(5,5,10,10,0,PI,PIE);")[0]).toStartWith("arc 5 5 10 10 0 3.1416 3 ");
  expect(drawn("rect(0,0,10,10,2);")[0]).toStartWith("path M 2 0 L 8 0 Q 10 0 10 2");
  expect(drawn("bezier(0,0,1,1,2,2,3,3);")[0]).toStartWith("path M 0 0 C 1 1 2 2 3 3 ");
  expect(drawn("curve(0,0,6,6,12,12,18,18);")[0]).toStartWith("path M 6 6 C 8 8 10 10 12 12 ");
});

test("vertex shapes", () => {
  expect(drawn("beginShape(); vertex(0,0); vertex(5,0); quadraticVertex(5,5,0,5); endShape(CLOSE);")).toEqual([
    `path M 0 0 L 5 0 Q 5 5 0 5 Z ${WHITE}`,
  ]);
  expect(drawn("beginShape(TRIANGLES); for (int i = 0; i < 6; i++) vertex(i, i % 3); endShape();").length).toBe(2);
  expect(drawn("beginShape(QUAD_STRIP); for (int i = 0; i < 6; i++) vertex(i, i % 2); endShape();").length).toBe(2);
  expect(drawn("beginShape(); vertex(0,0); vertex(9,0); vertex(9,9); beginContour(); vertex(2,2); vertex(3,3); vertex(3,2); endContour(); endShape(CLOSE);")[0])
    .toBe(`path M 0 0 L 9 0 L 9 9 Z M 2 2 L 3 3 L 3 2 Z ${WHITE}`);
  expect(drawn("beginShape(); curveVertex(0,0); curveVertex(6,6); curveVertex(12,12); curveVertex(18,18); endShape();")[0])
    .toStartWith("path M 6 6 C 8 8 10 10 12 12 ");
  expect(drawn("stroke(0); beginShape(POINTS); vertex(1,1); vertex(2,2); endShape();")).toEqual([
    "point 1 1 #FF000000", "point 2 2 #FF000000",
  ]);
});

test("transforms, push and pop", () => {
  expect(drawn("push(); translate(10,20); fill(255,0,0); rect(0,0,1,1); pop(); rect(0,0,1,1);")).toEqual([
    "transform 1 0 0 1 10 20", "rect 0 0 1 1 #FFFF0000 none 1", "transform 1 0 0 1 0 0", `rect 0 0 1 1 ${WHITE}`,
  ]);
  expect(drawn("translate(5,5); rotate(HALF_PI); scale(2); resetMatrix();")).toEqual([
    "transform 1 0 0 1 5 5", "transform 0 1 -1 0 5 5", "transform 0 2 -2 0 5 5", "transform 1 0 0 1 0 0",
  ]);
});

test("each draw() starts with a fresh transform", () => {
  const s = sketch("void setup() { noStroke(); } void draw() { translate(1,0); rect(0,0,1,1); }");
  s.running.frame!();
  s.running.frame!();
  expect(s.log().filter((l) => l.startsWith("transform"))).toEqual([
    "transform 1 0 0 1 1 0", "transform 1 0 0 1 0 0", "transform 1 0 0 1 1 0",
  ]);
});

test("colour modes and parts of colours", () => {
  expect(printed(`color c = color(255, 128, 0, 64); println(red(c) + " " + green(c) + " " + blue(c) + " " + alpha(c));
    println(lerpColor(#000000, #FFFFFF, 0.5)); println(hue(#FF0000) + " " + saturation(#FF0000) + " " + brightness(#FF0000));
    colorMode(HSB, 360, 100, 100); println(color(120, 100, 100)); println(color(0, 0, 50));
    colorMode(RGB, 1.0); println(color(1.0, 0, 0)); println(red(#FF0000));`)).toBe(
    "255.0 128.0 0.0 64.0\n#FF7F7F7F\n0.0 255.0 255.0\n#FF00FF00\n#FF808080\n#FFFF0000\n1.0\n",
  );
  expect(drawn("fill(0, 128); rect(0,0,1,1); fill(#FF0000, 0); rect(0,0,1,1);")).toEqual([
    "rect 0 0 1 1 #80000000 none 1", "rect 0 0 1 1 #00FF0000 none 1",
  ]);
});

test("text", () => {
  const log = drawn(`textSize(20); textAlign(CENTER, TOP); fill(0); text("hi", 5, 6); text(7, 1, 2); text(1.5, 1, 2);`);
  expect(log[0]).toBe("text hi 5 6 #FF000000 20 sans-serif 3 101");
  expect(log[1]).toStartWith("text 7 1 2");
  expect(printed(`println(textWidth("abcd")); textSize(10); println(textWidth("abcd")); PFont f = createFont("Courier", 30); textFont(f); println(textAscent() > 0);`))
    .toBe("28.8\n24.0\ntrue\n");
});

test("curve helpers", () => {
  expect(printed("println(bezierPoint(0,0,10,10,0.5)); println(curvePoint(0,6,12,18,0.5)); println(bezierTangent(0,1,2,3,0.5));"))
    .toBe("5.0\n9.0\n3.0\n");
});

test("width, height, frameCount and loop control", () => {
  const s = sketch(`void setup() { size(30, 40); println(width + " " + height + " " + frameCount); }
    void draw() { println(frameCount); if (frameCount == 2) noLoop(); }
    void mousePressed() { redraw(); }`);
  for (let i = 0; i < 4; i++) s.running.frame!();
  expect(s.printed()).toBe("30 40 0\n1\n2\n");
  s.running.event({ type: "mousedown", x: 1, y: 1, button: 0 });
  s.running.frame!();
  s.running.frame!();
  expect(s.printed()).toBe("30 40 0\n1\n2\n3\n");
});

test("noLoop in setup still draws once", () => {
  const s = sketch("void setup() { noLoop(); } void draw() { println(1); }");
  s.running.frame!();
  s.running.frame!();
  expect(s.printed()).toBe("1\n");
});

test("exit() stops the program without an error", () => {
  const s = sketch("void draw() { println(1); exit(); println(2); }");
  s.running.frame!();
  s.running.frame!();
  expect(s.printed()).toBe("1\n");
  expect(s.running.finished()).toBe(true);
});

test("mouse events", () => {
  const s = sketch(`
    void draw() {}
    void mousePressed() { println("down " + mouseX + " " + mouseY + " " + (mouseButton == LEFT) + " " + mousePressed); }
    void mouseReleased() { println("up " + mousePressed); }
    void mouseClicked() { println("click"); }
    void mouseMoved() { println("move " + pmouseX + " " + mouseX); }
    void mouseDragged() { println("drag"); }
    void mouseWheel(float amount) { println("wheel " + amount); }`);
  const e = s.running.event;
  e({ type: "mousemove", x: 4, y: 5, button: 0 });
  e({ type: "mousedown", x: 4, y: 5, button: 0 });
  e({ type: "mouseup", x: 4, y: 5, button: 0 });
  e({ type: "mousedown", x: 4, y: 5, button: 2 });
  e({ type: "mousemove", x: 8, y: 5, button: 2 });
  e({ type: "mouseup", x: 8, y: 5, button: 2 });
  e({ type: "wheel", amount: -1 });
  expect(s.printed()).toBe(
    "move 4 4\ndown 4 5 true true\nup false\nclick\ndown 4 5 false true\ndrag\nup false\nwheel -1.0\n",
  );
});

test("the first mouse position does not draw a line from the corner", () => {
  const s = sketch("void draw() { println(pmouseX + \" \" + pmouseY); }");
  s.running.event({ type: "mousedown", x: 30, y: 40, button: 0 });
  s.running.frame!();
  expect(s.printed()).toBe("30 40\n");
});

test("keyboard events", () => {
  const s = sketch(`
    void draw() {}
    void keyPressed() { if (key == CODED) println("code " + (keyCode == UP)); else println("key " + key + " " + keyPressed); }
    void keyReleased() { println("released " + keyPressed); }
    void keyTyped() { println("typed " + key); }`);
  s.running.event({ type: "keydown", key: "a" });
  s.running.event({ type: "keyup", key: "a" });
  s.running.event({ type: "keydown", key: "ArrowUp" });
  s.running.event({ type: "keydown", key: "Enter" });
  expect(s.printed()).toBe("key a true\ntyped a\nreleased false\ncode true\nkey \n true\ntyped \n\n");
});

test("a sketch with callbacks but no draw() waits for input", () => {
  const s = sketch("void mousePressed() { println(mouseX); }");
  expect(s.running.frame).toBeUndefined();
  expect(s.running.interactive).toBe(true);
  s.running.event({ type: "mousedown", x: 3.9, y: 0, button: 0 });
  expect(s.printed()).toBe("3\n");
});

test("time and frame rate", () => {
  expect(printed("println(year() > 2000 && month() >= 1 && day() >= 1 && hour() >= 0 && minute() >= 0 && second() >= 0 && millis() >= 0);"))
    .toBe("true\n");
  const s = sketch("void setup() { frameRate(30); delay(5); cursor(HAND); noCursor(); smooth(); noSmooth(); } void draw() {}");
  expect(s.env.control.frameRate).toBe(30);
});

test.each(["pop();", "popMatrix();", "while (true) push();", "endShape();", "vertex(1,1);", "textSize(-1);", "frameRate(0);"])(
  "runtime error: %s",
  (source) => expect(() => sketch(source)).toThrow(RuntimeError),
);

test("same drawing with and without optimization", () => {
  const source = `size(50,50); for (int i = 0; i < 5; i++) { push(); translate(i * 10, 0); rotate(i * 0.1); fill(i * 40, 0, 0);
    triangle(0,0,5,0,0,5); pop(); }`;
  expect(sketch(source, true).log()).toEqual(sketch(source, false).log());
});
